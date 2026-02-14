## 任务

帮我生成JMeter 测试脚本配置，可以直接导入JMeter使用。
我的JMeter版本是5.6.3，请确保你有对应的知识。如果没有请你上网搜索JMeter 官方文档。

## 测试说明

1. 目标qps = 5qps，并发5个线程，持续30秒。
2. 并发测试“测试API”中的Api，确保每个api被测到的概率一样。

## 测试API

### 参数说明

1. JSESSIONID不需要
2. tokenId为全局变量，我会再测试前手动设置。
3. url的host部分也是全局变量。
4. targetId是全局变量，由我手动设置
5. subscriberIdList从全局的subscriberId列表中随机选取，每次随机使用1~2个。
6. 时间范围随机取：[2026.01.30 00:00:00, 2026.01.30 23:59:59]、[2026-01-28 12:00:00,2026-02-04 11:59:59]、[2026-01-05 12:00:00,2026-02-04 11:59:59]、[2025-11-06 12:00:00,2026-02-04 11:59:59]
7. dataList Api比较特殊，使用它的tableId参数作为接口标识符的一部分：比如dataList_raw_loc、dataList_raw_ipdr、dataList_ipdr_l1，作为三个API。
8. 其他参数保持不变即可。

### API Curl 样例列表

```powershell
curl --location 'http://localhost:9999/targetManage/detail/targetProfile/trafficUsage' 
--header 'Content-Type: application/json' 
--header 'Cookie: JSESSIONID=90ddaec3-e5a5-4db2-84c0-f0d4edbf1a99; tokenId=fdd246c4fcae82fe41921def69b4e86e' 
--data '{
    "subscriberIdList": [
        "8617227574386",
        "8619098066485",
        "8618573163761"
    ],
    "endTime": "2026-02-03 23:59:59",
    "startTime": "2026-01-21 00:00:00",
    "targetId": "1e75a49f02fef0f5de71e7aa581fe75c"
}'
```

```powershell
curl --location 'http://localhost:9999/targetManage/detail/applicationUsage/lastActive24Hour' 
--header 'Content-Type: application/json' 
--header 'Cookie: JSESSIONID=90ddaec3-e5a5-4db2-84c0-f0d4edbf1a99; tokenId=fdd246c4fcae82fe41921def69b4e86e' 
--data '{
    "subscriberIdList": [
        "8617227574386",
        "8619098066485",
        "8618573163761"
    ],
    "endTime": "2026-02-03 13:59:59",
    "startTime": "2026-02-02 14:00:00"
}'
```

```powershell
curl --location 'http://localhost:9999/targetManage/detail/applicationUsage/lastActive7Day' \
--header 'Content-Type: application/json' \
--header 'Cookie: JSESSIONID=90ddaec3-e5a5-4db2-84c0-f0d4edbf1a99; tokenId=fdd246c4fcae82fe41921def69b4e86e' \
--data '{
    "subscriberIdList": [
        "8617227574386",
        "8619098066485",
        "8618573163761"
    ],
    "endTime": "2026-02-03 13:59:59",
    "startTime": "2026-01-27 14:00:00"
}'
```

```powershell
curl --location 'http://localhost:9999/targetManage/detail/applicationUsage/locationDetail' \
--header 'Content-Type: application/json' \
--header 'Cookie: JSESSIONID=90ddaec3-e5a5-4db2-84c0-f0d4edbf1a99; tokenId=fdd246c4fcae82fe41921def69b4e86e' \
--data '{
    "subscriberIdList": [
        "8617227574386",
        "8619098066485",
        "8618573163761"
    ],
    "endTime": "2026-02-03 13:59:59",
    "startTime": "2026-01-27 14:00:00"
}'
```

```powershell
curl --location 'http://localhost:9999/targetManage/detail/activityEvents/dataList' \
--header 'Content-Type: application/json' \
--header 'Cookie: JSESSIONID=90ddaec3-e5a5-4db2-84c0-f0d4edbf1a99; tokenId=fdd246c4fcae82fe41921def69b4e86e' \
--data '{
    "targetId": "1e75a49f02fef0f5de71e7aa581fe75c",
    "tableId": "ntc_raw_loc.json",
    "startTime": "2026-01-27 14:00:00",
    "endTime": "2026-02-03 13:59:59",
    "subscriberIdList": [
        "8617227574386",
        "8619098066485",
        "8618573163761"
    ],
    "advancedFilterList": [
    ]
}'
```

```powershell
curl --location 'http://localhost:9999/targetManage/detail/activityEvents/dataList' \
--header 'Content-Type: application/json' \
--header 'Cookie: JSESSIONID=90ddaec3-e5a5-4db2-84c0-f0d4edbf1a99; tokenId=fdd246c4fcae82fe41921def69b4e86e' \
--data '{
    "targetId": "1e75a49f02fef0f5de71e7aa581fe75c",
    "tableId": "ntc_raw_ipdr.json",
    "startTime": "2026-01-27 14:00:00",
    "endTime": "2026-02-03 13:59:59",
    "subscriberIdList": [
        "8617227574386",
        "8619098066485",
        "8618573163761"
    ],
    "advancedFilterList": [
        {
            "column": "c2s_byte_num",
            "operator": "BETWEEN",
            "valueList": [
                10,
                null
            ]
        },
        {
            "column": "duration",
            "operator": "BETWEEN",
            "valueList": [
                1,
                null
            ]
        }
    ]
}'
```

```powershell
curl --location 'http://localhost:9999/targetManage/detail/activityEvents/dataList' \
--header 'Content-Type: application/json' \
--header 'Cookie: tokenId=fdd246c4fcae82fe41921def69b4e86e' \
--data '{
    "targetId": "1e75a49f02fef0f5de71e7aa581fe75c",
    "tableId": "ntc_agg_ipdr_l1.json",
    "startTime": "2026-01-27 14:00:00",
    "endTime": "2026-02-03 13:59:59",
    "subscriberIdList": [
        "8617227574386",
        "8619098066485",
        "8618573163761"
    ],
    "advancedFilterList": [
        {
            "column": "c2s_byte_num",
            "operator": "BETWEEN",
            "valueList": [
                10,
                null
            ]
        }
    ]
}'
```

```powershell
curl --location 'http://localhost:9999/targetManage/detail/movementAnalysis/detail' \
--header 'Content-Type: application/json' \
--header 'Cookie: JSESSIONID=90ddaec3-e5a5-4db2-84c0-f0d4edbf1a99; tokenId=fdd246c4fcae82fe41921def69b4e86e' \
--data '{
    "subscriberIdList": [
        "8617227574386",
        "8618573163761"
    ],
    "startTime": "2026-01-27 20:00:00",
    "endTime": "2026-02-03 19:59:59"
}'
```
