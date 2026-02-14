#!/bin/bash

################################################################################
# 时间控制脚本 - 支持设置任意时间并禁用NTP/QEMU Guest Agent
# 
# 功能说明：
#   - 临时禁用系统时间同步（NTP和QEMU Guest Agent）
#   - 设置系统时间为任意指定时间
#   - 完成测试后可一键恢复时间同步
#
# 使用场景：
#   - 测试时间相关的功能（如定时任务、时间校验等）
#   - 需要模拟特定时间的场景
#
# 技术说明：
#   - 使用 timedatectl 统一管理时间（自动同步系统时间和硬件时钟）
#   - 切换时钟源以避免KVM虚拟化层面的强制时间同步
#   - 记录并精确恢复原始服务状态（只启动原本运行的服务）
#
# ⚠️ 重要限制：
#   - 在KVM虚拟机中，即使禁用了所有时间同步服务并切换了时钟源
#   - 宿主机仍可能在虚拟化层面强制同步硬件时钟（RTC）。测试发现无法保持硬件时钟，只能保持系统时间几分钟，然后就会被宿主机同步回去。
#   - 如果时间无法保持稳定，建议使用 libfaketime 方案
#     （只修改应用层时间，不修改系统时间，不受虚拟化层影响）
#
################################################################################

set -e  # 遇到错误立即退出脚本

################################################################################
# BACKUP_FILE 说明：
#
# 这个文件用来保存脚本执行过程中的信息，具体作用：
#
# 1. 记录被停止的服务
#    - 当执行 "stop" 时，脚本会停止 QEMU Guest Agent 等服务
#    - 将停止的服务名称保存到 BACKUP_FILE
#    - 这样恢复时就知道哪些服务需要重新启动
#
# 2. 记录操作时间戳
#    - 记录禁用时间同步时的系统时间
#    - 便于调试和审计
#
# 3. 恢复时的参考
#    - 执行 "resume" 时，脚本会读取此文件
#    - 根据文件内容恢复被停止的服务
#    - 防止误启动原本没有运行的服务
#
# 4. 保存时机 ⭐
#    - 在收集完原始状态后**立即保存**（第2步）
#    - 在执行任何修改操作之前保存
#    - 这样即使后续操作失败，也能正确恢复到原始状态
#
# 5. 双重备份策略 🔄
#    - 主备份：/tmp/time_control_backup.txt（优先使用，速度快）
#    - 副备份：脚本目录/time_control_backup.txt（防止系统重启后/tmp被清空）
#    - resume时：优先读取主备份，如果没有则读取副备份
#    - resume后：删除两份备份文件
#
# 文件内容示例：
#   BACKUP_TIME=2026-01-22 15:00:00
#   ORIGINAL_CLOCKSOURCE=kvm-clock
#   STOPPED_NTP_SERVICES=systemd-timesyncd
#   QEMU_WAS_RUNNING=yes
#
################################################################################
BACKUP_FILE_TMP="/tmp/time_control_backup.txt"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKUP_FILE_LOCAL="$SCRIPT_DIR/time_control_backup.txt"

# ============================================================================
# 日志输出函数
# ============================================================================

# 信息日志
log_info() {
    echo "[INFO] $1"
}

# 成功日志
log_success() {
    echo "[SUCCESS] $1"
}

# 警告日志
log_warn() {
    echo "[WARN] $1"
}

# 错误日志
log_error() {
    echo "[ERROR] $1"
}

# ============================================================================
# show_status() - 显示当前时间状态
# 
# 功能：
#   - 显示系统时间（Linux系统时间）
#   - 显示硬件时钟（主板CMOS中的时间）
#   - 显示时钟源状态（kvm-clock, acpi_pm, tsc等）
#   - 显示NTP状态（是否在自动同步）
#   - 显示NTP服务状态（systemd-timesyncd, ntpd, chronyd）
#   - 显示QEMU Guest Agent状态（KVM虚拟机时间同步服务）
# ============================================================================
show_status() {
    echo ""
    echo "=== 当前时间状态 ==="
    echo "系统时间 (Local time):     $(date '+%Y-%m-%d %H:%M:%S')"
    echo "UTC时间  (Universal time): $(date -u '+%Y-%m-%d %H:%M:%S') UTC"
    echo "硬件时钟 (RTC time):        $(sudo hwclock --show 2>/dev/null || echo '无法读取')"
    
    echo ""
    echo "说明："
    echo "  - Local time:     应用程序看到的本地时间（含时区）"
    echo "  - Universal time: 全球标准时间（UTC，不含时区）"
    echo "  - RTC time:       主板CMOS存储的时间（断电保持）"
    
    echo ""
    echo "⚠️  注意：在KVM虚拟机环境中，硬件时钟可能会被宿主机自动同步"
    echo "   如果时间无法保持稳定，建议使用 libfaketime 方案（command.sh 脚本）"
    
    echo ""
    echo "=== 时钟源状态 ==="
    current_cs=$(cat /sys/devices/system/clocksource/clocksource0/current_clocksource 2>/dev/null || echo "unknown")
    available_cs=$(cat /sys/devices/system/clocksource/clocksource0/available_clocksource 2>/dev/null || echo "unknown")
    echo "当前时钟源: $current_cs"
    echo "可用时钟源: $available_cs"
    
    echo ""
    echo "=== NTP状态 ==="
    timedatectl status | grep -E "NTP|synchronized"
    
    echo ""
    echo "=== NTP服务状态 ==="
    for service in systemd-timesyncd ntpd chronyd; do
        if systemctl is-active --quiet $service 2>/dev/null; then
            echo "✅ $service: 运行中"
        else
            echo "❌ $service: 已停止"
        fi
    done
    
    echo ""
    echo "=== QEMU Guest Agent 状态 ==="
    if systemctl is-active --quiet qemu-guest-agent 2>/dev/null; then
        echo "✅ QEMU Guest Agent: 运行中"
    else
        echo "❌ QEMU Guest Agent: 已停止"
    fi
}

# ============================================================================
# stop_time_sync() - 禁用时间同步并设置指定时间
#
# 参数：
#   $1 - 目标时间（格式：'YYYY-MM-DD HH:MM:SS' 或 'YYYY-MM-DD' 或 'HH:MM:SS'）
#
# 执行步骤：
#   1. 收集原始状态（时钟源、NTP服务、QEMU状态）
#   2. 立即保存备份信息到BACKUP_FILE（防止后续操作失败导致无法恢复）⭐
#   3. 切换时钟源（从kvm-clock切换到acpi_pm或tsc）- 防止KVM层面时间同步
#   4. 禁用NTP（网络时间协议）- 防止系统自动从网络同步时间
#   5. 停止NTP相关服务（systemd-timesyncd, ntpd, chronyd）
#   6. 停止QEMU Guest Agent - 防止KVM虚拟机自动同步时间
#   7. 设置系统时间（自动同步到硬件时钟）
#   8. 强制再次同步硬件时钟（防止被虚拟化层改回去）
# ============================================================================
stop_time_sync() {
    local target_time="$1"
    
    # 验证时间格式是否有效
    # 使用 date -d 命令尝试解析时间，如果格式错误会返回错误
    if ! date -d "$target_time" &>/dev/null; then
        log_error "无效的时间格式: $target_time"
        echo "正确格式: 'YYYY-MM-DD HH:MM:SS' 或 'YYYY-MM-DD' 或 'HH:MM:SS'"
        echo "例如: '2025-12-28 15:00:00' 或 '2025-12-28' 或 '15:00:00'"
        exit 1
    fi
    
    echo "=== 开始禁用时间同步 ==="
    
    # ========================================================================
    # 第1步：收集原始状态信息（不做任何修改）
    # ========================================================================
    log_info "收集原始状态信息..."
    
    # 1.1 收集时钟源信息
    current_clocksource=$(cat /sys/devices/system/clocksource/clocksource0/current_clocksource 2>/dev/null || echo "unknown")
    available_clocksources=$(cat /sys/devices/system/clocksource/clocksource0/available_clocksource 2>/dev/null || echo "")
    
    log_info "当前时钟源: $current_clocksource"
    log_info "可用时钟源: $available_clocksources"
    
    # 1.2 检查哪些NTP服务原本在运行
    original_ntp_services=""
    for service in systemd-timesyncd ntpd chronyd; do
        if systemctl is-active --quiet $service 2>/dev/null; then
            if [ -z "$original_ntp_services" ]; then
                original_ntp_services="$service"
            else
                original_ntp_services="$original_ntp_services,$service"
            fi
        fi
    done
    log_info "原本运行的NTP服务: ${original_ntp_services:-无}"
    
    # 1.3 检查QEMU Guest Agent是否运行
    qemu_was_running="no"
    if systemctl is-active --quiet qemu-guest-agent 2>/dev/null; then
        qemu_was_running="yes"
    fi
    log_info "QEMU Guest Agent原本状态: $qemu_was_running"
    
    # ========================================================================
    # 第2步：立即保存备份信息（在任何修改操作之前！）
    # ========================================================================
    log_info "保存原始状态到备份文件..."
    
    # 生成备份内容
    backup_content=$(cat <<EOF
BACKUP_TIME=$(date '+%Y-%m-%d %H:%M:%S')
ORIGINAL_CLOCKSOURCE=$current_clocksource
STOPPED_NTP_SERVICES=$original_ntp_services
QEMU_WAS_RUNNING=$qemu_was_running
EOF
)
    
    # 保存到 /tmp（主备份，优先使用）
    echo "$backup_content" | sudo tee "$BACKUP_FILE_TMP" > /dev/null
    log_info "主备份已保存: $BACKUP_FILE_TMP"
    
    # 保存到脚本目录（副备份，防重启丢失）
    echo "$backup_content" | sudo tee "$BACKUP_FILE_LOCAL" > /dev/null
    log_info "副备份已保存: $BACKUP_FILE_LOCAL"
    
    log_success "原始状态已双重备份，即使操作失败或系统重启也可以正确恢复"
    
    # ========================================================================
    # 第3步：切换时钟源
    # ========================================================================
    log_info "切换时钟源..."
    
    # 如果当前是 kvm-clock，尝试切换到其他时钟源
    if [ "$current_clocksource" = "kvm-clock" ]; then
        if echo "$available_clocksources" | grep -q "acpi_pm"; then
            log_info "切换时钟源: kvm-clock -> acpi_pm"
            echo acpi_pm | sudo tee /sys/devices/system/clocksource/clocksource0/current_clocksource > /dev/null
        elif echo "$available_clocksources" | grep -q "tsc"; then
            log_info "切换时钟源: kvm-clock -> tsc"
            echo tsc | sudo tee /sys/devices/system/clocksource/clocksource0/current_clocksource > /dev/null
        else
            log_warn "没有找到可替换的时钟源，时间可能仍会被同步"
        fi
    fi
    
    # ========================================================================
    # 第4步：禁用NTP协议
    # ========================================================================
    log_info "禁用NTP服务..."
    
    # timedatectl set-ntp false 的作用：
    # 1. 禁用系统级NTP时间同步功能
    # 2. 允许手动设置时间（否则 timedatectl set-time 会报错）
    # 3. 通知systemd不要自动同步时间
    #
    # 这是修改系统时间的前置条件，必须先执行
    sudo timedatectl set-ntp false 2>/dev/null || log_warn "timedatectl命令失败，尝试其他方式"
    
    # ========================================================================
    # 第5步：停止NTP相关服务（只停止原本运行的）
    # ========================================================================
    # 不同的Linux发行版可能使用不同的NTP服务：
    #   - systemd-timesyncd: systemd内置的时间同步服务（常见）
    #   - ntpd: 传统的NTP守护进程
    #   - chronyd: 更现代的NTP实现（Red Hat/CentOS常用）
    #
    # 注意：这里已经知道哪些服务原本在运行（在第1步收集的）
    if [ -n "$original_ntp_services" ]; then
        IFS=',' read -ra services <<< "$original_ntp_services"
        for service in "${services[@]}"; do
            if [ -n "$service" ]; then
                log_info "停止 $service 服务..."
                sudo systemctl stop $service 2>/dev/null || log_warn "停止 $service 失败"
            fi
        done
    else
        log_info "没有运行中的NTP服务需要停止"
    fi
    
    # ========================================================================
    # 第6步：停止QEMU Guest Agent（如果原本在运行）
    # ========================================================================
    # QEMU Guest Agent是KVM虚拟机中的时间同步代理
    # 即使NTP被禁用，KVM虚拟机仍可能通过此代理进行时间同步
    # 因此需要单独停止此服务
    if [ "$qemu_was_running" = "yes" ]; then
        log_info "停止 QEMU Guest Agent 服务..."
        sudo systemctl stop qemu-guest-agent || log_warn "停止 QEMU Guest Agent 失败"
    else
        log_info "QEMU Guest Agent 原本未运行，跳过停止"
    fi
    
    # ========================================================================
    # 第7步：设置系统时间（自动同步到硬件时钟）
    # ========================================================================
    log_info "设置系统时间为: $target_time"
    
    # timedatectl set-time 的优势：
    # 1. 自动同步到硬件时钟（RTC），无需手动执行 hwclock --systohc
    # 2. 自动处理时区转换（本地时间 <-> UTC）
    # 3. 更安全、更现代的API
    # 
    # 等价于以下两步操作：
    #   date -s "$target_time"      # 设置系统时间
    #   hwclock --systohc           # 同步到硬件时钟
    #
    # 注意：必须先执行 timedatectl set-ntp false 禁用NTP，否则会报错
    sudo timedatectl set-time "$target_time" || {
        log_warn "timedatectl 设置失败，尝试使用传统方法"
        sudo date -s "$target_time"
        sudo hwclock --systohc
    }
    
    # ========================================================================
    # 第8步：强制再次同步硬件时钟（防止被虚拟化层改回去）
    # ========================================================================
    # 在KVM虚拟机中，即使切换了时钟源，硬件时钟仍可能被宿主机强制同步
    # 因此在设置完时间后，再手动强制同步一次硬件时钟
    log_info "强制同步系统时间到硬件时钟..."
    sleep 1  # 等待1秒，让系统时间稳定
    sudo hwclock --systohc
    
    # 验证硬件时钟是否设置成功
    rtc_time=$(sudo hwclock --show 2>/dev/null | awk '{print $1, $2, $3, $4}')
    log_info "当前硬件时钟: $rtc_time"
    
    # 警告：硬件时钟可能仍会被虚拟化层同步回去
    echo ""
    log_warn "注意：在KVM虚拟机中，硬件时钟可能会被宿主机自动同步回去"
    log_warn "如果时间无法保持，建议使用 libfaketime 方案（command.sh）"
    
    log_success "时间同步已禁用，时间设置完成"
    
    # 显示备份的状态信息
    echo ""
    echo "=== 已保存的原始状态 ==="
    if [ -f "$BACKUP_FILE_TMP" ]; then
        cat "$BACKUP_FILE_TMP"
        echo ""
        echo "备份位置："
        echo "  主备份: $BACKUP_FILE_TMP"
        echo "  副备份: $BACKUP_FILE_LOCAL"
    fi
    
    show_status
    
    echo ""
    echo "提示: 运行 '$0 resume' 来恢复时间同步"
}

# ============================================================================
# resume_time_sync() - 恢复时间同步
#
# 功能说明：
#   1. 恢复原始时钟源
#   2. 重新启用NTP（网络时间协议）
#   3. 只启动原本运行中的NTP服务（不启动原本停止的）
#   4. 只启动原本运行中的QEMU Guest Agent（不启动原本停止的）
#   5. 系统时间会自动同步到正确的网络时间
#   6. 清理备份文件
#
# 执行步骤：
#   0. 确定使用哪个备份文件（优先使用/tmp主备份，不存在则用脚本目录副备份）
#   1. 恢复原始时钟源（从acpi_pm/tsc恢复到kvm-clock）
#   2. 启用NTP协议
#   3. 只启动原本运行的NTP服务（不启动原本停止的）
#   4. 只启动原本运行的QEMU Guest Agent（不启动原本停止的）
#   5. 删除两份备份文件（清理临时数据）
# ============================================================================
resume_time_sync() {
    echo "=== 开始恢复时间同步 ==="
    
    # ========================================================================
    # 第0步：确定使用哪个备份文件（优先使用主备份）
    # ========================================================================
    BACKUP_FILE=""
    if [ -f "$BACKUP_FILE_TMP" ]; then
        BACKUP_FILE="$BACKUP_FILE_TMP"
        log_info "使用主备份: $BACKUP_FILE_TMP"
    elif [ -f "$BACKUP_FILE_LOCAL" ]; then
        BACKUP_FILE="$BACKUP_FILE_LOCAL"
        log_info "主备份不存在，使用副备份: $BACKUP_FILE_LOCAL"
    else
        log_error "未找到备份文件，无法恢复！"
        echo "请检查是否执行过 stop 命令"
        exit 1
    fi
    
    # ========================================================================
    # 第1步：恢复原始时钟源
    # ========================================================================
    original_clocksource=$(grep "ORIGINAL_CLOCKSOURCE=" "$BACKUP_FILE" | cut -d'=' -f2)
    if [ -n "$original_clocksource" ] && [ "$original_clocksource" != "unknown" ]; then
        log_info "恢复时钟源: $original_clocksource"
        echo "$original_clocksource" | sudo tee /sys/devices/system/clocksource/clocksource0/current_clocksource > /dev/null 2>&1 || log_warn "恢复时钟源失败"
    fi
    
    # ========================================================================
    # 第2步：启用NTP
    # ========================================================================
    log_info "启用NTP服务..."
    sudo timedatectl set-ntp true 2>/dev/null || log_warn "timedatectl命令失败"
    
    # ========================================================================
    # 第3步：启动NTP相关服务（只启动原本运行的）
    # ========================================================================
    # 从备份文件读取哪些NTP服务原本在运行
    # 只启动那些原本在运行的服务，不启动原本就停止的服务
    stopped_ntp_services=$(grep "STOPPED_NTP_SERVICES=" "$BACKUP_FILE" | cut -d'=' -f2)
    if [ -n "$stopped_ntp_services" ]; then
        # 将逗号分隔的服务列表转换为数组
        IFS=',' read -ra services <<< "$stopped_ntp_services"
        for service in "${services[@]}"; do
            if [ -n "$service" ]; then
                log_info "启动 $service 服务（恢复到原本运行状态）..."
                sudo systemctl start $service 2>/dev/null || log_warn "启动 $service 失败"
            fi
        done
    else
        log_info "没有需要恢复的NTP服务"
    fi
    
    # ========================================================================
    # 第4步：启动QEMU Guest Agent（只在原本运行时启动）
    # ========================================================================
    # 检查备份文件中的记录，确认该服务原本是否在运行
    # 只有原本在运行的才恢复，防止启动原本没有运行的服务
    qemu_was_running=$(grep "QEMU_WAS_RUNNING=" "$BACKUP_FILE" | cut -d'=' -f2)
    if [ "$qemu_was_running" = "yes" ]; then
        log_info "启动 QEMU Guest Agent 服务（恢复到原本运行状态）..."
        sudo systemctl start qemu-guest-agent || log_warn "启动 QEMU Guest Agent 失败"
    else
        log_info "QEMU Guest Agent 原本未运行，跳过启动"
    fi
    
    log_success "时间同步已恢复"
    show_status
    
    # ========================================================================
    # 第5步：清理备份文件（删除两份备份）
    # ========================================================================
    # 删除两个备份文件，因为已经恢复完成
    # 下次stop时会重新创建
    log_info "清理备份文件..."
    sudo rm -f "$BACKUP_FILE_TMP" && log_info "已删除主备份: $BACKUP_FILE_TMP"
    sudo rm -f "$BACKUP_FILE_LOCAL" && log_info "已删除副备份: $BACKUP_FILE_LOCAL"
}

# ============================================================================
# show_help() - 显示帮助信息
# ============================================================================
show_help() {
    cat << EOF
时间控制脚本 - 用于测试环境时间模拟

用法:
  $0 stop "YYYY-MM-DD HH:MM:SS"    禁用时间同步并设置指定时间
  $0 resume                         恢复时间同步
  $0 status                         显示当前时间状态
  $0 help                           显示此帮助信息

示例:
  # 设置时间为2025-12-28 15:00:00
  $0 stop "2025-12-28 15:00:00"
  
  # 只设置日期
  $0 stop "2025-12-28"
  
  # 只设置时间
  $0 stop "15:00:00"
  
  # 恢复正常时间同步
  $0 resume
  
  # 查看当前状态
  $0 status

注意:
  - 需要使用 sudo 权限
  - 使用此脚本时，系统时间不会自动更新
  - 完成测试后记得运行 'resume' 恢复时间同步
  - 支持的时间格式: 'YYYY-MM-DD HH:MM:SS' 或 'YYYY-MM-DD' 或 'HH:MM:SS'

EOF
}

# ============================================================================
# main() - 主程序入口
#
# 功能说明：
#   根据用户提供的第一个参数来决定执行哪个操作
#   使用 case 语句进行分支处理
# ============================================================================
main() {
    # 根据第一个命令行参数执行不同操作
    case "$1" in
        # ====================================================================
        # stop 命令：禁用时间同步并设置指定时间
        # 用法: ./script.sh stop "2025-12-28 15:00:00"
        # ====================================================================
        stop)
            if [ -z "$2" ]; then
                log_error "缺少时间参数"
                echo "用法: $0 stop \"YYYY-MM-DD HH:MM:SS\""
                exit 1
            fi
            stop_time_sync "$2"
            ;;
        
        # ====================================================================
        # resume 命令：恢复时间同步
        # 用法: ./script.sh resume
        # ====================================================================
        resume)
            resume_time_sync
            ;;
        
        # ====================================================================
        # status 命令：显示当前时间状态
        # 用法: ./script.sh status
        # ====================================================================
        status)
            show_status
            ;;
        
        # ====================================================================
        # help 命令：显示帮助信息
        # 用法: ./script.sh help 或 ./script.sh --help 或 ./script.sh -h
        # ====================================================================
        help|--help|-h)
            show_help
            ;;
        
        # ====================================================================
        # 其他情况：命令不存在或未提供命令
        # ====================================================================
        *)
            if [ -z "$1" ]; then
                # 没有提供任何参数时显示帮助
                show_help
            else
                # 未知命令
                log_error "未知命令: $1"
                echo "使用 '$0 help' 查看帮助"
                exit 1
            fi
            ;;
    esac
}

# ============================================================================
# 权限检查 - 确保脚本以适当的权限运行
#
# 说明：
#   - 大多数操作需要root权限（sudo）
#   - status 和 help 命令不需要root权限
#   - 如果普通用户运行 stop/resume，会提示使用 sudo
# ============================================================================
if [[ $EUID -ne 0 ]] && [[ "$1" != "help" ]] && [[ "$1" != "--help" ]] && [[ "$1" != "-h" ]] && [[ "$1" != "status" ]]; then
    log_error "此脚本需要root权限"
    echo "请使用: sudo $0 $@"
    exit 1
fi

# ============================================================================
# 执行主程序
# ============================================================================
main "$@"
