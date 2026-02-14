#!/bin/bash

# Configuration
JMX_FILE="target_manage_test.jmx"
REPORT_DIR="report_$(date +%Y%m%d_%H%M%S)"
JTL_FILE="result_$(date +%Y%m%d_%H%M%S).jtl"

# Determine JMeter command
if [ -x "./bin/jmeter" ]; then
    JMETER_CMD="./bin/jmeter"
    echo "Using local JMeter: $JMETER_CMD"
else
    JMETER_CMD="jmeter"
fi

# Initialize variables (empty means use JMX defaults)
HOST=""
PORT=""
THREADS=""
DURATION=""
RAMPUP=""
TIME_RANGE_MODE=""
SUBSCRIBER_COUNT=""
APP_COUNT=""
PHOENIX_PORT=""
EVENT_IDS=""

# Help function
usage() {
    echo "Usage: $0 [options]"
    echo "Options:"
    echo "  -h <host>       Target host IP"
    echo "  -p <port>       Target port"
    echo "  -t <threads>    Number of threads"
    echo "  -d <duration>   Test duration in seconds"
    echo "  -r <rampup>     Ramp-up time in seconds"
    echo "  -m <mode>       Time range mode: 1d|1w|1m|3m|mixed (default: mixed)"
    echo "  -c <count>      Number of subscriber IDs to select (default: 2)"
    echo "  -a <count>      Number of applications to select (default: max)"
    echo "  -pp <port>      Port for Phoenix Search API (default: 9002)"
    echo "  -e <ids>        Comma-separated event IDs for async execution (default: 91,92,93,94,95)"
    echo "  -j <jmx_file>   JMeter script file (default: $JMX_FILE)"
    echo "  --help          Show this help message"
    echo ""
    echo "Note: If an option is omitted, the default value defined in the JMX file will be used."
    exit 1
}

# Parse command line arguments
while [[ "$#" -gt 0 ]]; do
    case $1 in
        -h) HOST="$2"; shift ;;
        -p) PORT="$2"; shift ;;
        -t) THREADS="$2"; shift ;;
        -d) DURATION="$2"; shift ;;
        -r) RAMPUP="$2"; shift ;;
        -m) TIME_RANGE_MODE="$2"; shift ;;
        -c) SUBSCRIBER_COUNT="$2"; shift ;;
        -a) APP_COUNT="$2"; shift ;;
        -pp) PHOENIX_PORT="$2"; shift ;;
        -e) EVENT_IDS="$2"; shift ;;
        -j) JMX_FILE="$2"; shift ;;
        --help) usage ;;
        *) echo "Unknown parameter: $1"; usage ;;
    esac
    shift
done

# Check if JMX file exists
if [ ! -f "$JMX_FILE" ]; then
    echo "Error: JMeter script '$JMX_FILE' not found!"
    exit 1
fi

# Build JMeter command arguments
JMETER_ARGS="-n -t \"$JMX_FILE\" -l \"$JTL_FILE\" -e -o \"$REPORT_DIR\""

# Show real-time statistics every 5 seconds (default is 30)
JMETER_ARGS="$JMETER_ARGS -Jsummariser.interval=5"

# Append properties only if they are set
[ -n "$HOST" ] && JMETER_ARGS="$JMETER_ARGS -Jhost=\"$HOST\""
[ -n "$PORT" ] && JMETER_ARGS="$JMETER_ARGS -Jport=\"$PORT\""
[ -n "$THREADS" ] && JMETER_ARGS="$JMETER_ARGS -Jthreads=\"$THREADS\""
[ -n "$DURATION" ] && JMETER_ARGS="$JMETER_ARGS -Jduration=\"$DURATION\""
[ -n "$RAMPUP" ] && JMETER_ARGS="$JMETER_ARGS -JrampUp=\"$RAMPUP\""
[ -n "$TIME_RANGE_MODE" ] && JMETER_ARGS="$JMETER_ARGS -JtimeRangeMode=\"$TIME_RANGE_MODE\""
[ -n "$SUBSCRIBER_COUNT" ] && JMETER_ARGS="$JMETER_ARGS -JsubscriberCount=\"$SUBSCRIBER_COUNT\""
[ -n "$APP_COUNT" ] && JMETER_ARGS="$JMETER_ARGS -JappCount=\"$APP_COUNT\""
[ -n "$PHOENIX_PORT" ] && JMETER_ARGS="$JMETER_ARGS -JphoenixPort=\"$PHOENIX_PORT\""
[ -n "$EVENT_IDS" ] && JMETER_ARGS="$JMETER_ARGS -JeventIds=\"$EVENT_IDS\""

echo "=================================================="
echo "Starting JMeter Load Test"
echo "JMX File: $JMX_FILE"
echo "Report Dir: $REPORT_DIR"
[ -n "$HOST" ] && echo "Host Override: $HOST"
[ -n "$THREADS" ] && echo "Threads Override: $THREADS"
echo "=================================================="
echo "Executing: jmeter $JMETER_ARGS"
echo "=================================================="

# Fix for JDK 8 where G1GC is experimental
# Put UnlockExperimentalVMOptions in HEAP (which comes before GC_ALGO in the argument order)
export HEAP="-XX:+UnlockExperimentalVMOptions -Xms1g -Xmx1g -XX:MaxMetaspaceSize=256m"

# Execute JMeter
eval "$JMETER_CMD" $JMETER_ARGS

echo ""
if [ $? -eq 0 ]; then
    echo "Test completed successfully!"
    echo "HTML Report: $REPORT_DIR/index.html"
else
    echo "Test failed!"
fi
