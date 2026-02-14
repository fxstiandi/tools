#!/bin/bash
appName=$(ls | grep .jar$)
current_dir="$(cd "$(dirname "$0")" && pwd)"

# 计算时间偏移量：目标时间 2025-12-28 15:00:00
target_timestamp=$(date -d "2025-12-28 15:00:00" +%s)000
current_timestamp=$(date +%s)000
time_offset=$((target_timestamp - current_timestamp))

JAVA_OPTS="-agentpath:$current_dir/libfaketime -XX:+UnlockDiagnosticVMOptions -XX:DisableIntrinsic=_currentTimeMillis -XX:CompileCommand=quiet -XX:CompileCommand=exclude,java/lang/System.currentTimeMillis -XX:CompileCommand=exclude,jdk/internal/misc/VM.getNanoTimeAdjustment -Dfaketime.offset.ms=$time_offset -server -Xms2048m -Xmx2048m -Xss256k -Xmn800m -XX:MetaspaceSize=256m -XX:MaxMetaspaceSize=256m -XX:MaxGCPauseMillis=100 -XX:+ParallelRefProcEnabled -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/path/heap/dump"
if [ -z $appName ]; then
	echo "Please check that this script and your jar-package is in the same directory!"
	exit 1
fi
param0=$0
param1=$1
param2=$2
paramcount=$#
function start() {
	if [ $paramcount -ne 2 ]; then
		echo "should have profiles.active parameter"
		exit 1	 
	fi
	
	count=$(ps -ef | grep java | grep $appName | wc -l)
	if [ $count != 0 ]; then
		echo "Maybe $appName is running, please check it..."
	else
		echo "The $appName profiles.active=$param2 is starting..."
		echo "Time offset: $time_offset ms (target: 2025-12-28 15:00:00)"
		# 添加-Dloader.path参数以加载lib目录下的jar包
		nohup java ${JAVA_OPTS} -Dloader.path=$current_dir/lib/ -jar -Dspring.profiles.active=$param2 $current_dir/$appName >$current_dir/logs/start.log 2>&1 &
	fi
}

function stop() {
	appId=$(ps -ef | grep java | grep $appName | awk '{print $2}')
	if [ -z $appId ]; then
		echo "Maybe $appName not running, please check it..."
	else
		echo "stop $appName ....."
		kill $appId
	fi
}

function status() {
	appId=$(ps -ef | grep java | grep $appName | awk '{print $2}')
	if [ -z $appId ]; then
		echo -e "\033[31m $appName Not running \033[0m"
	else
		echo -e "\033[32m $appName Running [$appId] \033[0m"
	fi
}

function restart() {
	stop
	for i in {3..1}; do
		echo -n "$i "
		sleep 1
	done
	echo 0
	start
}

function usage() {
	echo "Usage: $0 start dev\test\product | stop | restart dev\test\product | status | stop "
	echo "Example: $0 start dev"
	exit 1
}
case $1 in
start)
	start
	;;
stop)
	stop
	;;
restart)
	restart
	;;
status)
	status
	;;
*)
	usage
	;;
esac
