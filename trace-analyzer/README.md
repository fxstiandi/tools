# Glowroot 追踪分析工具

## 简介

这是一个用于分析Glowroot APM追踪报告的Web工具，能够从HTML格式的追踪文件中提取数据库查询性能数据，并生成Excel报告。

## 主要功能

✅ **批量文件上传** - 支持同时上传多个Glowroot HTML追踪文件  
✅ **智能SQL提取** - 从Trace Entries中提取完整SQL语句  
✅ **参数自动填充** - 将SQL中的`?`占位符替换为实际参数值  
✅ **性能统计** - 自动计算总追踪数、总查询数、平均耗时、最大耗时  
✅ **搜索与排序** - 支持按接口、SQL、文件名搜索，支持所有列排序  
✅ **Excel导出** - 一键导出包含详细数据和统计信息的Excel报告  
✅ **源文件追踪** - 记录每条查询来自哪个追踪文件  

## 使用方法

### 1. 打开工具

在浏览器中打开 `index.html` 文件：
- 双击文件，或
- 在浏览器中按 `Ctrl+O` 选择文件

### 2. 上传追踪文件

- 点击"选择文件"按钮，或
- 直接拖放HTML文件到上传区域
- 支持一次选择多个文件

### 3. 查看分析结果

工具会自动解析文件并显示：
- **统计卡片**: 总追踪数、总查询数、平均耗时、最大耗时
- **数据表格**: 包含以下列：
  - 序号
  - 接口名称
  - Query耗时 (ms)
  - 执行次数
  - SQL语句 (参数已填充)
  - 时间戳
  - 来源文件

### 4. 搜索和排序

- **搜索**: 在搜索框中输入关键词，可搜索接口、SQL语句或文件名
- **排序**: 点击列标题即可按该列排序，再次点击切换升序/降序

### 5. 导出Excel

点击"导出到Excel"按钮，生成的Excel文件包含两个工作表：
- **Query Analysis**: 所有查询的详细数据
- **Statistics**: 汇总统计信息

## 数据提取逻辑

工具从Glowroot HTML文件的以下部分提取数据：

1. **headerJson** - 获取接口名称、开始时间、总耗时
2. **entriesJson** - 提取SQL语句和参数：
   - `Preparing:` 开头的消息 → SQL模板
   - `Parameters:` 开头的消息 → 参数值
   - 自动匹配并合并SQL模板与参数
3. **queriesJson** - 获取查询统计信息（耗时、执行次数等）
4. **sharedQueryTextsJson** - 获取完整的SQL文本

### SQL参数替换示例

**原始SQL模板**:
```sql
SELECT * FROM target_manage WHERE ID=? AND IS_DELETE=0
```

**参数**:
```
b3c56de059c6c5a96f9457a90d9ca4b3(String)
```

**最终SQL**:
```sql
SELECT * FROM target_manage WHERE ID='b3c56de059c6c5a96f9457a90d9ca4b3' AND IS_DELETE=0
```

## 技术栈

- **HTML5** - 页面结构
- **CSS3** - 现代化样式设计（渐变、毛玻璃效果、动画）
- **JavaScript (ES6+)** - 核心逻辑
- **SheetJS (XLSX)** - Excel文件生成

## 文件结构

```
trace-analyzer/
├── index.html          # 主页面
├── style.css           # 样式文件
├── app.js             # 核心逻辑
└── README.md          # 说明文档
```

## 浏览器兼容性

- Chrome 90+
- Edge 90+
- Firefox 88+
- Safari 14+

## 注意事项

1. 确保上传的是Glowroot导出的HTML格式追踪文件
2. 文件大小建议不超过10MB以保证性能
3. 对于大量文件，建议分批处理
4. Excel导出功能需要浏览器支持文件下载

## 更新日志

### v1.0.0 (2026-02-03)
- ✅ 初始版本发布
- ✅ 支持从Trace Entries提取完整SQL
- ✅ 自动填充SQL参数
- ✅ 添加源文件追踪
- ✅ 支持Excel导出

## 问题反馈

如有问题或建议，请联系开发团队。
