# Linux JMeter 压测指南

本文档介绍如何在 Linux 环境下使用 `run_test.sh` 脚本运行 JMeter 压力测试。

## 1. 准备工作

### 1.1 环境要求
确保 Linux 服务器上已安装：
- **Java (JDK 8+)**: 运行 `java -version` 检查。
- **JMeter (5.x)**: 建议版本 5.6.3。确保 `jmeter` 命令已添加到 PATH 环境变量中（即可以直接在终端输入 `jmeter`）。

### 1.2 文件上传
将以下文件上传到 Linux 服务器的同一目录下（例如 `/opt/loadtest/`）：
- `target_manage_test.jmx` (JMeter 脚本)
- `run_test.sh` (运行脚本)

### 1.3 赋予执行权限
在终端中进入该目录，并给予脚本执行权限：
```bash
chmod +x run_test.sh
```

## 2. 运行测试

使用 `run_test.sh` 脚本可以方便地运行测试。脚本会自动生成带有时间戳的 `report_xxx` 目录和 `.jtl` 结果文件。

### 2.1 默认运行
使用脚本中的默认参数（Host: 172.16.12.189, Port: 9999, Users: 5, Duration: 15s）：
```bash
./run_test.sh
```

### 2.2 自定义参数运行
你可以通过命令行参数修改配置，无需编辑脚本文件。

**常用参数：**
*   `-h`: 目标主机 IP
*   `-p`: 目标端口
*   `-t`: 并发线程数 (Users)
*   `-d`: 持续时间 (秒)
*   `-r`: 启动时间 (Ramp-up seconds)

**示例：**
1.  **测试 50 个并发，持续 60 秒**
    ```bash
    ./run_test.sh -t 50 -d 60
    ```

2.  **更改目标环境为 192.168.1.100，测试 100 并发**
    ```bash
    ./run_test.sh -h 192.168.1.100 -t 100
    ```

## 3. 查看报告

测试完成后，脚本会在当前目录下生成一个 `report_YYYYMMDD_HHMMSS` 文件夹。

### 3.1 将报告下载到本地
由于 Linux 终端无法直接查看 HTML，你需要将报告文件夹下载到 Windows 本地查看。

使用 `tar` 打包报告（方便下载）：
```bash
tar -czvf report.tar.gz report_20260204_153000/
```
然后使用 `scp` 或 SFTP 工具（如 WinSCP, FinalShell）将 `report.tar.gz` 下载到本地解压。

### 3.2 浏览器查看
解压后，用浏览器（Chrome, Edge）打开文件夹中的 `index.html` 即可查看详细的性能测试报告。

---
**提示**：
如果是长时间压测，建议使用 `nohup` 后台运行，防止 SSH 断开导致测试中断：
```bash
nohup ./run_test.sh -t 50 -d 300 > test.log 2>&1 &
```
