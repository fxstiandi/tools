// 全局状态
let parsedData = [];
let filteredData = [];
let uploadedFiles = [];
let fileUrlMap = new Map();
let sortCriteria = [{ column: 'duration', direction: 'desc' }]; // 多列排序数组
let columnOrder = ['index', 'interface', 'duration', 'rows', 'sql', 'traceTime', 'file', 'tableName', 'identifierCount', 'timeSpan'];
let notesData = new Map();

// DOM元素
const fileInput = document.getElementById('fileInput');
const fileList = document.getElementById('fileList');
const statsSection = document.getElementById('statsSection');
const tableSection = document.getElementById('tableSection');
const emptyState = document.getElementById('emptyState');
const tableBody = document.getElementById('tableBody');
const searchInput = document.getElementById('searchInput');
const minDurationInput = document.getElementById('minDuration');
const exportBtn = document.getElementById('exportBtn');
const loadingOverlay = document.getElementById('loadingOverlay');
const toast = document.getElementById('toast');
const sqlModal = document.getElementById('sqlModal');
const sqlModalContent = document.getElementById('sqlModalContent');

// 文件选择处理
fileInput.addEventListener('change', handleFileSelect);

async function handleFileSelect(e) {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    showLoading();
    
    try {
        const processedFiles = await processFiles(files);
        
        if (processedFiles.length === 0) {
            hideLoading();
            showToast('未找到有效的trace文件', 'error');
            return;
        }
        
        uploadedFiles = [...uploadedFiles, ...processedFiles];
        displayFileList();
        
        const results = await Promise.all(processedFiles.map(file => parseTraceFile(file)));
        results.forEach(data => {
            if (data) parsedData.push(...data);
        });
        
        applyFilters();
        updateUI();
        hideLoading();
        showToast(`成功加载 ${processedFiles.length} 个文件!`, 'success');
        
    } catch (error) {
        console.error('处理文件出错:', error);
        hideLoading();
        showToast('文件处理失败: ' + error.message, 'error');
    }
    
    e.target.value = '';
}

// 处理文件（包括 ZIP 解压）
async function processFiles(files) {
    const processedFiles = [];
    
    for (const file of files) {
        if (file.name.toLowerCase().endsWith('.zip')) {
            try {
                const zip = await JSZip.loadAsync(file);
                const zipName = file.name;
                
                for (const [relativePath, zipEntry] of Object.entries(zip.files)) {
                    if (!zipEntry.dir && relativePath.toLowerCase().endsWith('.html')) {
                        const blob = await zipEntry.async('blob');
                        const newFile = new File([blob], `${zipName}/${relativePath}`, { type: 'text/html' });
                        processedFiles.push(newFile);
                    }
                }
            } catch (error) {
                console.error(`解压 ${file.name} 失败:`, error);
                showToast(`解压 ${file.name} 失败`, 'error');
            }
        } else if (file.name.toLowerCase().endsWith('.html')) {
            processedFiles.push(file);
        }
    }
    
    return processedFiles;
}

// 显示文件列表
function displayFileList() {
    if (uploadedFiles.length === 0) {
        fileList.innerHTML = '';
        return;
    }

    fileList.innerHTML = `
        <div class="file-list">
            ${uploadedFiles.map(f => `
                <div class="file-chip" title="${escapeHtml(f.name)}">
                    <span class="file-name">${escapeHtml(f.name)}</span>
                    <span class="delete-btn" onclick="removeFile('${escapeHtml(f.name)}'); event.stopPropagation();">×</span>
                </div>
            `).join('')}
             ${uploadedFiles.length > 1 ? '<a href="#" onclick="clearAllFiles(); return false;" style="color: var(--danger-color); margin-left: 8px; text-decoration: none; font-size: 0.85rem; align-self: center;">清除全部</a>' : ''}
        </div>
    `;
}

// 清除所有文件
function clearAllFiles() {
    fileUrlMap.forEach(url => URL.revokeObjectURL(url));
    fileUrlMap.clear();

    uploadedFiles = [];
    parsedData = [];
    filteredData = [];
    displayFileList();
    updateUI();
    document.getElementById('fileInput').value = '';
    
    document.getElementById('totalTraces').textContent = '0';
    document.getElementById('totalQueries').textContent = '0';
    document.getElementById('avgDuration').textContent = '0ms';
    document.getElementById('maxDuration').textContent = '0ms';
}

// 删除文件
function removeFile(fileName) {
    if (!fileName) return;

    uploadedFiles = uploadedFiles.filter(f => f.name !== fileName);

    if (fileUrlMap.has(fileName)) {
        URL.revokeObjectURL(fileUrlMap.get(fileName));
        fileUrlMap.delete(fileName);
    }
    
    parsedData = parsedData.filter(q => q.sourceFile !== fileName);
    
    applyFilters();
    updateUI();
    displayFileList();
    
    if (uploadedFiles.length === 0) {
        clearAllFiles();
    }
}

// 解析Trace文件
async function parseTraceFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        
        reader.onload = function(e) {
            try {
                const htmlContent = e.target.result;
                const parser = new DOMParser();
                const doc = parser.parseFromString(htmlContent, 'text/html');
                
                const headerScript = doc.getElementById('headerJson');
                const entriesScript = doc.getElementById('entriesJson');
                const queriesScript = doc.getElementById('queriesJson');
                const sharedQueryTextsScript = doc.getElementById('sharedQueryTextsJson');
                
                if (!headerScript) {
                    console.warn('未找到headerJson:', file.name);
                    resolve([]);
                    return;
                }
                
                const headerData = JSON.parse(headerScript.textContent);
                const entries = entriesScript ? JSON.parse(entriesScript.textContent) : [];
                const queriesData = queriesScript ? JSON.parse(queriesScript.textContent) : [];
                const sharedQueryTexts = sharedQueryTextsScript ? JSON.parse(sharedQueryTextsScript.textContent) : [];
                
                const queries = extractQueries(headerData, entries, queriesData, sharedQueryTexts, file.name);
                resolve(queries);
                
            } catch (error) {
                console.error('文件解析错误:', file.name, error);
                reject(error);
            }
        };
        
        reader.onerror = () => reject(new Error('文件读取失败'));
        reader.readAsText(file);
    });
}

// SQL分析辅助函数
function extractTableName(sql) {
    try {
        const match = sql.match(/FROM\s+[`"]?(\w+)[`"]?/i);
        return match ? match[1] : null;
    } catch (e) {
        return null;
    }
}

function extractSubscriberCount(sql) {
    try {
        // 模式1: subscriber_id IN ('id1', 'id2')
        const inMatch = sql.match(/subscriber_id\s+IN\s*\(([^)]+)\)/i);
        if (inMatch) {
            // 排除 subscriber_id IN subs 的情况 (subs 是变量)
            if (!inMatch[1].trim().match(/^subs$/i)) {
                const ids = inMatch[1].split(',').filter(id => id.trim());
                return ids.length;
            }
        }
        
        // 模式2: [ 'id1', 'id2' ] AS subs (CTE定义)
        const cteMatch = sql.match(/\[([^\]]+)\]\s+AS\s+subs/i);
        if (cteMatch) {
            const content = cteMatch[1];
            // 简单统计以单引号包裹的项
            const ids = content.match(/'[^']+'/g);
            if (ids) {
                return ids.length;
            }
        }
        
        // 模式3: subscriber_id = 'id'
        const paramMatch = sql.match(/subscriber_id\s*=\s*'[^']+'/gi);
        if (paramMatch) {
            return paramMatch.length;
        }
        
        return 0;
    } catch (e) {
        return 0;
    }
}

function extractTimeSpan(sql, queryMetadata) {
    try {
        // 方式1: 从已替换的SQL中提取
        let timeMatch = sql.match(/start_time[^']*'([^']+)'[^']*end_time[^']*'([^']+)'/is);
        
        // 方式2: 如果有query metadata，从中提取（处理占位符情况）
        if (!timeMatch && queryMetadata && queryMetadata.suffix) {
            // 从suffix或其他元数据中提取时间信息
            const suffixMatch = queryMetadata.suffix.match(/(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})/g);
            if (suffixMatch && suffixMatch.length >= 2) {
                timeMatch = [null, suffixMatch[0], suffixMatch[1]];
            }
        }
        
        // 方式3: 匹配 ClickHouse CTE 定义 (针对 trace-20260203-133240-237.html)
        if (!timeMatch) {
             const tFromMatch = sql.match(/toUnixTimestamp\('([^']+)'\)\s+AS\s+t_from/i);
             const tToMatch = sql.match(/toUnixTimestamp\('([^']+)'\)\s+AS\s+t_to/i);
             
             if (tFromMatch && tToMatch) {
                 timeMatch = [null, tFromMatch[1], tToMatch[1]];
             }
        }
        
        // 方式4: 匹配 Unix 时间戳 (秒)
        if (!timeMatch) {
            const unixMatch = sql.match(/start_time\s+BETWEEN\s+(\d{10})\s+AND\s+(\d{10})/i);
            if (unixMatch) {
                // 转换为毫秒
                timeMatch = [null, parseInt(unixMatch[1]) * 1000, parseInt(unixMatch[2]) * 1000];
            }
        }

        // 方式5: 从SQL中查找时间模式（即使是占位符）
        if (!timeMatch) {
            // 尝试匹配 WHERE ... BETWEEN 或 >= / <= 模式
            const betweenMatch = sql.match(/BETWEEN\s+'?([^']+?)'?\s+AND\s+'?([^']+?)'?/is);
            if (betweenMatch) {
                timeMatch = [null, betweenMatch[1], betweenMatch[2]];
            }
        }
        
        if (timeMatch) {
            const startTime = new Date(timeMatch[1]);
            const endTime = new Date(timeMatch[2]);
            if (!isNaN(startTime) && !isNaN(endTime)) {
                const daysDiff = Math.ceil((endTime - startTime) / (1000 * 60 * 60 * 24));
                // 使用本地时间格式化，包含时分秒
                const startStr = startTime.toLocaleString('zh-CN', { hour12: false });
                const endStr = endTime.toLocaleString('zh-CN', { hour12: false });
                
                return {
                    days: daysDiff,
                    startDate: startStr,
                    endDate: endStr
                };
            }
        }
        return null;

    } catch (e) {
        return null;
    }
}

function generateAutoNote(query, queryMetadata) {
    try {
        const sql = query.sql;
        const interfaceName = query.interface;
        
        const result = {
            tableName: '',
            identifierCount: '',
            timeSpan: ''
        };
        
        if (interfaceName && (interfaceName.includes('/targetManage/detail/activityEvents/dataList') || interfaceName.includes('lastActive7Day'))) {
            const tableName = extractTableName(sql);
            if (tableName) {
                result.tableName = tableName;
            }
        }
        
        // 确保使用 queryObj 中的 rows，而不是重新解析 sql
        // 之前的 extractSubscriberCount 可能对于这种 count(*) 不准确，
        // 或者这里是指 subscriber_id 的个数?
        // 我们假设用户指的是 sql 中涉及的 ID 个数

        
        const subCount = extractSubscriberCount(sql);
        if (subCount > 0) {
            result.identifierCount = `${subCount}个`;
            result._identifierCountValue = subCount; // 存储数值用于排序
        } else {
            result._identifierCountValue = 0;
        }
        
        const timeSpan = extractTimeSpan(sql, queryMetadata);
        if (timeSpan !== null) {
            const rangeText = `${timeSpan.startDate} ~ ${timeSpan.endDate}`;
            // 存储数值用于排序 (天数)
            result._timeSpanDays = timeSpan.days;
            
            // 只有当天数大于1时才显示"X天"，否则显示具体时间
            // 添加 title 属性以支持鼠标悬停显示完整时间范围
            if (timeSpan.days > 1) {
                result.timeSpan = `<span title="${rangeText}" style="cursor: help; border-bottom: 1px dotted #999;">${timeSpan.days}天</span>`;
            } else {
                result.timeSpan = rangeText;
            }
        } else {
            result._timeSpanDays = 0;
        }
        
        return result;
    } catch (e) {
        console.error('生成自动备注失败:', e);
        return { tableName: '', identifierCount: '', timeSpan: '' };
    }
}

// 从Trace数据中提取查询信息
// 从Trace数据中提取查询信息
function extractQueries(headerData, entries, queriesData, sharedQueryTexts, fileName) {
    const queries = [];
    
    try {
        const transactionName = headerData.transactionName || 'Unknown';
        const startTime = headerData.captureTime || headerData.startTime || Date.now();
        
        // 1. 构建SQL参数映射表 (从Timeline entries中提取)
        // Map: NormalizedSQL -> ParameterString
        const sqlParamsMap = new Map();
        let lastPreparing = null;
        
        entries.forEach(entry => {
            const msg = entry.message || '';
            
            // 匹配 Preparing: SQL语句
            const prepMatch = msg.match(/Preparing:\s+(.+)$/);
            if (prepMatch) {
                lastPreparing = prepMatch[1].trim(); 
            }
            
            // 匹配 Parameters: value(Type), value(Type)
            const paramMatch = msg.match(/Parameters:\s+(.+)$/);
            if (paramMatch && lastPreparing) {
                // 规范化SQL key用于匹配
                const key = lastPreparing.replace(/\s+/g, ' ').toLowerCase().trim();
                sqlParamsMap.set(key, paramMatch[1].trim());
                lastPreparing = null; // 消费掉
            }
        });
        
        // 2. 处理查询数据 (Aggregates)
        queriesData.forEach(qm => {
            const sharedIndex = qm.sharedQueryTextIndex;
            if (sharedIndex === undefined || sharedIndex >= sharedQueryTexts.length) return;
            
            const sharedText = sharedQueryTexts[sharedIndex];
            // sharedText可能是对象或字符串
            let sqlTemplate = typeof sharedText === 'string' ? sharedText : (sharedText.fullText || sharedText.text || '');
            
            // 规范化SQL用于匹配参数
            const normalizedSql = sqlTemplate.replace(/\s+/g, ' ').toLowerCase().trim();
            const paramsStr = sqlParamsMap.get(normalizedSql);
            
            let finalSql = sqlTemplate;
            
            if (paramsStr) {
                 // 解析参数字符串: value(Type), value(Type)
                 // 使用正则全局匹配提取所有参数对
                 const paramRegex = /(.+?)\(([^)]+)\)(?:, |$)/g;
                 let match;
                 const params = [];
                 
                 // 必须重置lastIndex因为是全局匹配
                 paramRegex.lastIndex = 0;
                 
                 while ((match = paramRegex.exec(paramsStr)) !== null) {
                     params.push({
                         val: match[1].trim(), 
                         type: match[2].trim()
                     });
                 }
                 
                 // 替换问号占位符
                 params.forEach(p => {
                     let replacement = p.val;
                     const t = p.type.toLowerCase();
                     
                     // 为字符串和日期类型添加引号
                     if (t.includes('string') || t.includes('date') || t.includes('timestamp') || t.includes('varchar')) {
                         replacement = `'${replacement}'`;
                     } else if (t.includes('null')) {
                         replacement = 'NULL';
                     }
                     
                     // 替换第一个出现的 ?
                     finalSql = finalSql.replace('?', replacement);
                 });
            }
            
            const rows = qm.totalRows || 0;
            const uniqueId = `${fileName}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            
            const queryObj = {
                id: uniqueId,
                interface: transactionName,
                duration: (qm.totalDurationNanos || 0) / 1000000,
                executionCount: qm.executionCount || 1,
                rows: rows,
                sql: finalSql,
                traceTime: new Date(startTime).toLocaleString('zh-CN'),
                sourceFile: fileName,
                tableName: '',
                identifierCount: '',
                timeSpan: ''
            };
            
            // 生成自动分析信息 (表名, 标识符数, 时间跨度)
            // 注意：此时finalSql已经包含具体参数值，利于提取
            const autoInfo = generateAutoNote(queryObj, qm);
            queryObj.tableName = autoInfo.tableName;
            queryObj.identifierCount = autoInfo.identifierCount;
            queryObj.timeSpan = autoInfo.timeSpan;
            queryObj._identifierCountValue = autoInfo._identifierCountValue || 0;
            queryObj._timeSpanDays = autoInfo._timeSpanDays || 0;
            
            // 初始化错误信息
             let hasError = false;
             let errorMessage = '';
             // 注意：这里我们无法直接精确对应queriesData项到具体的entry错误，
             // 除非我们遍历entries查找对应SQL的异常。
             // 简便起见，如果整个trace有错且SQL相关，可能需要标记。
             // 但目前的逻辑是entries循环检测错误，这里暂且保留默认无错，
             // 或者如果queriesData本身有failureMessage则使用它
             /* if (qm.failureMessage) {
                 hasError = true;
                 errorMessage = qm.failureMessage;
             } */
             // 之前的逻辑是遍历entries找错误，这里简化处理，优先保证SQL正确
             // 若需保留错误检测，可检查entries是否有exception并只在界面提示
             
            queryObj.hasError = hasError;
            queryObj.errorMessage = errorMessage;
            
            queries.push(queryObj);
        });
        
    } catch (error) {
        console.error('提取查询信息失败:', error, fileName);
    }
    
    return queries;
}

// 更新UI
function updateUI() {
    if (parsedData.length === 0) {
        emptyState.style.display = 'flex';
        statsSection.style.display = 'none';
        tableSection.style.display = 'none';
    } else {
        emptyState.style.display = 'none';
        statsSection.style.display = 'block';
        tableSection.style.display = 'block';
        
        updateStats();
        renderTable();
    }
}

// 更新统计信息
function updateStats() {
    const durations = parsedData.map(q => q.duration);
    const totalQueries = parsedData.length;
    const avgDuration = totalQueries > 0 ? (durations.reduce((a, b) => a + b, 0) / totalQueries).toFixed(2) : 0;
    const maxDuration = totalQueries > 0 ? Math.max(...durations).toFixed(2) : 0;
    
    const statsSection = document.getElementById('statsSection');
    statsSection.innerHTML = ''; // 清空内容以重新构建顺序
    
    // 1. 创建重置排序按钮 (放在最前面)
    const resetBtn = document.createElement('button');
    resetBtn.id = 'resetSortBtn';
    resetBtn.className = 'btn'; 
    resetBtn.textContent = '重置排序';
    resetBtn.style.padding = '2px 8px';
    resetBtn.style.fontSize = '0.85rem';
    resetBtn.style.cursor = 'pointer';
    resetBtn.style.border = '1px solid #ccc';
    resetBtn.style.borderRadius = '4px';
    resetBtn.style.backgroundColor = '#f8f9fa';
    // 动态更新排序提示
    const sortText = sortCriteria.map(c => {
        const colMap = {
            'duration': '耗时', 'rows': '行数', 'interface': '接口', 
            'traceTime': '时间', 'file': '文件', 'tableName': '表名',
            'identifierCount': '标识符', 'timeSpan': '跨度'
        };
        return `${colMap[c.column] || c.column} ${c.direction === 'asc' ? '↑' : '↓'}`;
    }).join(' > ');
    resetBtn.title = sortText ? `当前排序: ${sortText}` : '当前无排序';

    resetBtn.onclick = () => {
         sortCriteria = []; // 清空所有排序
         updateSortIcons();
         sortData();
         renderTable();
    };
    
    statsSection.appendChild(resetBtn);

    // 2. 创建统计指标 (使用 span 包裹以利用 flex gap 产生间距)
    const metrics = [
        { label: '总Trace', value: uploadedFiles.length },
        { label: '总查询', value: totalQueries },
        { label: '平均耗时', value: avgDuration + 'ms' },
        { label: '最慢查询', value: maxDuration + 'ms' }
    ];

    metrics.forEach(m => {
        const span = document.createElement('span');
        // 添加一点左右padding，确保视觉上更宽松
        span.style.padding = '0 5px';
        span.innerHTML = `<span style="color:#666">${m.label}:</span> <strong>${m.value}</strong>`;
        statsSection.appendChild(span);
    });
}

// 渲染表格
function renderTable() {
    if (filteredData.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="${columnOrder.length}" style="text-align:center;padding:40px;color:#6b7280;">没有匹配的数据</td></tr>`;
        return;
    }
    
    tableBody.innerHTML = filteredData.map((query, index) => {
        const rowClass = query.hasError ? 'row-error' : '';
        
        const cells = columnOrder.map(col => {
            switch (col) {
                case 'index':
                    return `<td>${index + 1}</td>`;
                case 'interface':
                    const interfaceIcon = query.hasError ? '<span class="icon-warning" title="执行出错">⚠️</span>' : '';
                    return `<td>${interfaceIcon} ${escapeHtml(query.interface)}</td>`;
                case 'duration':
                    return `<td style="font-weight:600;color:${query.hasError ? '#e53e3e' : '#667eea'};">${query.duration.toFixed(2)}ms</td>`;
                case 'rows':
                    return `<td style="font-weight:600;color:#764ba2;">${query.rows || 0}</td>`;
                case 'sql':
                    return `<td><code class="query-text" onclick="showSqlModal(${index})">${escapeHtml(query.sql)}</code></td>`;
                case 'traceTime':
                    return `<td>${query.traceTime}</td>`;
                case 'file':
                    const fileUrl = getFileUrl(query.sourceFile);
                    // 只显示文件名，去除可能存在的路径
                    const displayFileName = query.sourceFile.split(/[/\\]/).pop();
                    return `<td><a href="${fileUrl}" target="_blank" title="${query.sourceFile}" style="color:var(--primary-color);text-decoration:none;border-bottom:1px solid transparent;transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--primary-color)'" onmouseout="this.style.borderColor='transparent'">${escapeHtml(displayFileName)}</a></td>`;
                case 'tableName':
                    return `<td>${escapeHtml(query.tableName)}</td>`;
                case 'identifierCount':
                    return `<td>${escapeHtml(query.identifierCount)}</td>`;
                case 'timeSpan':
                    return `<td>${query.timeSpan}</td>`;
                default:
                    return '<td></td>';
            }
        }).join('');
        
        return `<tr class="${rowClass}">${cells}</tr>`;
    }).join('');
}

// 获取文件URL
function getFileUrl(fileName) {
    if (fileUrlMap.has(fileName)) {
        return fileUrlMap.get(fileName);
    }
    
    const file = uploadedFiles.find(f => f.name === fileName);
    if (file) {
        const url = URL.createObjectURL(file);
        fileUrlMap.set(fileName, url);
        return url;
    }
    
    return '#';
}

// 过滤器
searchInput.addEventListener('input', applyFilters);
minDurationInput.addEventListener('input', applyFilters);

function applyFilters() {
    const searchTerm = searchInput.value.toLowerCase().trim();
    const minDuration = parseFloat(minDurationInput.value) || 0;
    
    filteredData = parsedData.filter(query => {
        const matchesSearch = !searchTerm || 
            query.interface.toLowerCase().includes(searchTerm) || 
            query.sql.toLowerCase().includes(searchTerm);
        const matchesDuration = query.duration >= minDuration;
        return matchesSearch && matchesDuration;
    });
    
    sortData();
    renderTable();
}

// 排序
// 排序
document.querySelectorAll('.sortable').forEach(th => {
    th.addEventListener('click', () => {
        const column = th.dataset.column;
        
        // 查找是否已存在
        const existingIndex = sortCriteria.findIndex(c => c.column === column);
        
        if (existingIndex !== -1) {
            // 已存在，检查当前状态
            const currentDir = sortCriteria[existingIndex].direction;
            if (currentDir === 'desc') {
                // Desc -> Asc
                sortCriteria[existingIndex].direction = 'asc';
            } else {
                // Asc -> Remove
                sortCriteria.splice(existingIndex, 1);
            }
        } else {
            // 不存在，追加到末尾
            sortCriteria.push({ column: column, direction: 'desc' });
        }
        
        updateSortIcons();
        sortData();
        renderTable();
    });
});

function updateSortIcons() {
    document.querySelectorAll('.sortable').forEach(th => {
        th.classList.remove('sorted-asc', 'sorted-desc');
        th.removeAttribute('data-sort-index');
        
        // 移除旧的序号显示（如果有）
        const badge = th.querySelector('.sort-badge');
        if (badge) badge.remove();
    });
    
    sortCriteria.forEach((crit, index) => {
        const th = document.querySelector(`.sortable[data-column="${crit.column}"]`);
        if (th) {
            th.classList.add(crit.direction === 'asc' ? 'sorted-asc' : 'sorted-desc');
            
            // 添加排序序号
            let badge = document.createElement('span');
            badge.className = 'sort-badge';
            badge.textContent = index + 1;
            badge.style.fontSize = '0.75rem';
            badge.style.marginLeft = '4px';
            badge.style.backgroundColor = '#e2e8f0';
            badge.style.padding = '0 4px';
            badge.style.borderRadius = '4px';
            badge.style.color = '#4a5568';
            th.appendChild(badge);
        }
    });
}

function sortData() {
    filteredData.sort((a, b) => {
        for (const crit of sortCriteria) {
            let aVal, bVal;
            const column = crit.column;
            const direction = crit.direction;
            
            switch (column) {
                case 'duration':
                    aVal = a.duration;
                    bVal = b.duration;
                    break;
                case 'rows':
                    aVal = a.rows || 0;
                    bVal = b.rows || 0;
                    break;
                case 'interface':
                    aVal = a.interface;
                    bVal = b.interface;
                    break;
                case 'traceTime':
                    aVal = a.traceTime;
                    bVal = b.traceTime;
                    break;
                case 'file':
                    aVal = a.sourceFile;
                    bVal = b.sourceFile;
                    break;
                case 'tableName':
                    aVal = a.tableName || '';
                    bVal = b.tableName || '';
                    break;
                case 'identifierCount':
                    aVal = a._identifierCountValue || 0;
                    bVal = b._identifierCountValue || 0;
                    break;
                case 'timeSpan':
                    aVal = a._timeSpanDays || 0;
                    bVal = b._timeSpanDays || 0;
                    break;
                default:
                    aVal = 0;
                    bVal = 0;
            }
            
            let comparison = 0;
            if (typeof aVal === 'string') {
                comparison = aVal.localeCompare(bVal);
            } else {
                comparison = aVal - bVal;
            }
            
            if (comparison !== 0) {
                return direction === 'asc' ? comparison : -comparison;
            }
        }
        return 0;
    });
}

// 导出Excel
exportBtn.addEventListener('click', exportToExcel);

function exportToExcel() {
    if (filteredData.length === 0) {
        showToast('没有数据可导出', 'error');
        return;
    }
    
    try {
        const excelData = filteredData.map((query, index) => ({
            '序号': index + 1,
            '接口': query.interface,
            'Query耗时(ms)': query.duration.toFixed(2),
            '返回行数': query.rows || 0,
            'SQL语句': query.sql,
            '请求时间': query.traceTime,
            '来源文件': query.sourceFile,
            '错误信息': query.hasError ? query.errorMessage : '',
            '表名': query.tableName || '',
            '标识符': query.identifierCount || '',
            '时间跨度': query.timeSpan || ''
        }));
        
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(excelData);
        
        ws['!cols'] = [
            { wch: 6 },   // 序号
            { wch: 30 },  // 接口
            { wch: 15 },  // 耗时
            { wch: 10 },  // 返回行数
            { wch: 60 },  // SQL
            { wch: 20 },  // 请求时间
            { wch: 30 },  // 文件
            { wch: 40 },  // 错误信息
            { wch: 20 },  // 表名
            { wch: 15 },  // 标识符
            { wch: 35 }   // 时间跨度
        ];
        
        XLSX.utils.book_append_sheet(wb, ws, 'Query Analysis');
        
        const uniqueFiles = new Set(filteredData.map(q => q.sourceFile)).size;
        const fileName = `trace_analysis_${uniqueFiles}files_${filteredData.length}queries_${new Date().toISOString().slice(0, 10)}.xlsx`;
        
        XLSX.writeFile(wb, fileName);
        showToast('导出成功!', 'success');
        
    } catch (error) {
        console.error('导出失败:', error);
        showToast('导出失败: ' + error.message, 'error');
    }
}

// 工具函数
function showLoading() {
    loadingOverlay.style.display = 'flex';
}

function hideLoading() {
    loadingOverlay.style.display = 'none';
}

function showToast(message, type = 'info') {
    toast.textContent = message;
    toast.className = `toast ${type} show`;
    
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// SQL Modal
function showSqlModal(index) {
    const query = filteredData[index];
    if (query) {
        let htmlContent = '';
        
        if (query.hasError) {
            htmlContent += `
                <div class="error-message-box">
                    <div class="error-title">⚠️ 执行异常</div>
                    <div class="error-content">${escapeHtml(query.errorMessage)}</div>
                </div>
            `;
        }
        
        htmlContent += escapeHtml(query.sql);
        sqlModalContent.innerHTML = htmlContent;
        sqlModal.classList.add('show');
    }
}

function closeSqlModal() {
    sqlModal.classList.remove('show');
}

sqlModal.addEventListener('click', (e) => {
    if (e.target === sqlModal) {
        closeSqlModal();
    }
});

// 保存备注
function saveNote(id, text) {
    notesData.set(id, text);
    const query = parsedData.find(q => q.id === id);
    if (query) {
        query.notes = text;
    }
    localStorage.setItem('traceAnalyzerNotes', JSON.stringify(Array.from(notesData.entries())));
}

// 加载备注
function loadNotes() {
    try {
        const saved = localStorage.getItem('traceAnalyzerNotes');
        if (saved) {
            notesData = new Map(JSON.parse(saved));
        }
    } catch (e) {
        console.error('加载备注失败:', e);
    }
}

// 列拖动功能
let dragSrcEl = null;

function handleDragStart(e) {
    dragSrcEl = this;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/html', this.innerHTML);
    this.style.opacity = '0.4';
}

function handleDragOver(e) {
    if (e.preventDefault) {
        e.preventDefault();
    }
    e.dataTransfer.dropEffect = 'move';
    return false;
}

function handleDragEnter(e) {
    this.classList.add('over');
}

function handleDragLeave(e) {
    this.classList.remove('over');
}

function handleDrop(e) {
    if (e.stopPropagation) {
        e.stopPropagation();
    }
    
    if (dragSrcEl !== this) {
        const fromCol = dragSrcEl.getAttribute('data-column');
        const toCol = this.getAttribute('data-column');
        
        const fromIndex = columnOrder.indexOf(fromCol);
        const toIndex = columnOrder.indexOf(toCol);
        
        if (fromIndex !== -1 && toIndex !== -1) {
            columnOrder.splice(fromIndex, 1);
            columnOrder.splice(toIndex, 0, fromCol);
            
            localStorage.setItem('traceAnalyzerColumnOrder', JSON.stringify(columnOrder));
            
            applyColumnOrder();
            renderTable();
        }
    }
    
    return false;
}

function handleDragEnd(e) {
    this.style.opacity = '1';
    
    document.querySelectorAll('th').forEach(th => {
        th.classList.remove('over');
    });
}

function applyColumnOrder() {
    const headerRow = document.getElementById('tableHeaderRow');
    if (!headerRow) return;
    
    const headers = Array.from(headerRow.querySelectorAll('th'));
    const headerMap = new Map(headers.map(h => [h.getAttribute('data-column'), h]));
    
    headerRow.innerHTML = '';
    columnOrder.forEach(col => {
        const header = headerMap.get(col);
        if (header) {
            headerRow.appendChild(header);
        }
    });
    
    initDragHandlers();
}

function initDragHandlers() {
    const headers = document.querySelectorAll('#tableHeaderRow th');
    headers.forEach(th => {
        th.addEventListener('dragstart', handleDragStart, false);
        th.addEventListener('dragenter', handleDragEnter, false);
        th.addEventListener('dragover', handleDragOver, false);
        th.addEventListener('dragleave', handleDragLeave, false);
        th.addEventListener('drop', handleDrop, false);
        th.addEventListener('dragend', handleDragEnd, false);
    });
}

function loadColumnOrder() {
    try {
        const saved = localStorage.getItem('traceAnalyzerColumnOrder');
        if (saved) {
            const savedOrder = JSON.parse(saved);
            // 验证是否包含新列，如果不包含则重置
            const requiredCols = ['tableName', 'identifierCount', 'timeSpan'];
            const hasNewCols = requiredCols.every(col => savedOrder.includes(col));
            
            if (hasNewCols) {
                columnOrder = savedOrder;
            } else {
                // 旧版本列顺序，使用新的默认顺序
                console.log('检测到旧版列顺序，已重置为新版本');
                columnOrder = ['index', 'interface', 'duration', 'rows', 'sql', 'traceTime', 'file', 'tableName', 'identifierCount', 'timeSpan'];
                localStorage.setItem('traceAnalyzerColumnOrder', JSON.stringify(columnOrder));
            }
        }
    } catch (e) {
        console.error('加载列顺序失败:', e);
    }
}

// 页面加载初始化
document.addEventListener('DOMContentLoaded', () => {
    const durationHeader = document.querySelector('[data-column="duration"]');
    if (durationHeader) {
        durationHeader.classList.add('sorted-desc');
    }
    
    // 应用保存的列顺序
    loadNotes();
    loadColumnOrder();
    applyColumnOrder();  // 必须在加载后应用列顺序
    initDragHandlers();
    injectCustomStyles();
});

// 注入自定义样式以优化布局
function injectCustomStyles() {
    const style = document.createElement('style');
    style.textContent = `
        /* 页面宽度调大 */
        .container {
            max-width: 98% !important;
            padding-left: 15px !important;
            padding-right: 15px !important;
        }
        
        /* 表头不换行 */
        table th {
            white-space: nowrap !important;
        }
        
        /* 表格布局紧凑 */
        table th, table td {
            padding: 6px 8px !important;
            line-height: 1.4 !important;
        }
        
        /* 调整字体大小以适应紧凑布局 */
        .table {
            font-size: 0.9rem !important;
        }

        /* 强制统计栏单行显示 */
        #statsSection {
            display: flex !important;
            flex-direction: row !important;
            align-items: center !important;
            flex-wrap: nowrap !important;
            gap: 15px;
        }
        
        /* 如果统计项也是块级元素，强制转为inline-flex或适当处理 */
        #statsSection > div {
            white-space: nowrap;
        }
    `;
    document.head.appendChild(style);
}
