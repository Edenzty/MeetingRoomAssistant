// Generated from vikunja/requirements.json by build_priority_data.py
const priorityData = {
  "period": "四周（演示估算）",
  "goal": "让员工确认自己能做什么，并在需要人工处理时找到正确入口。",
  "items": [
    {
      "id": "PM-01",
      "title": "讲清预约与取消限制",
      "bucket": "验证中",
      "reach": 85,
      "impact": 2,
      "confidence": 0.9,
      "effort": 1,
      "acceptance": [
        "回答引用同一版规则，明确提前 7 天、单次最多 2 小时。",
        "取消规则说明 30 分钟阈值和对应操作入口。"
      ],
      "score": "153.00",
      "unique": 2,
      "feedback": [
        {
          "id": "F01",
          "demand": "PM-01",
          "reporter": "U01",
          "channel": "服务台",
          "note": "我想订下周培训室，没找到最早可以提前几天。"
        },
        {
          "id": "F02",
          "demand": "PM-01",
          "reporter": "U01",
          "channel": "问卷",
          "note": "之前也向服务台问过提前预约天数。"
        },
        {
          "id": "F03",
          "demand": "PM-01",
          "reporter": "U02",
          "channel": "内测",
          "note": "我以为可以一次把半天都订下来。"
        }
      ]
    },
    {
      "id": "PM-02",
      "title": "区分实时余量查询与代订请求",
      "bucket": "待排期",
      "reach": 65,
      "impact": 3,
      "confidence": 0.8,
      "effort": 2,
      "acceptance": [
        "明确预约系统是查询实时余量的入口。",
        "代订请求不得显示预约成功。"
      ],
      "score": "78.00",
      "unique": 2,
      "feedback": [
        {
          "id": "F04",
          "demand": "PM-02",
          "reporter": "U03",
          "channel": "访谈",
          "note": "助手说了可以订，我不知道有没有实际下单。"
        },
        {
          "id": "F05",
          "demand": "PM-02",
          "reporter": "U04",
          "channel": "内测",
          "note": "想查明天下午的空闲时段，需要明确去哪个页面。"
        }
      ]
    },
    {
      "id": "PM-03",
      "title": "取消请求信息不足时先追问",
      "bucket": "验证中",
      "reach": 45,
      "impact": 2,
      "confidence": 0.8,
      "effort": 1,
      "acceptance": [
        "未给开始时间时提示补充，给出时限后再选自助或转人工。"
      ],
      "score": "72.00",
      "unique": 1,
      "feedback": [
        {
          "id": "F06",
          "demand": "PM-03",
          "reporter": "U05",
          "channel": "服务台",
          "note": "会议推迟了，我只问了一句现在还能不能取消。"
        }
      ]
    },
    {
      "id": "PM-04",
      "title": "投影报修保留房间号和故障现象",
      "bucket": "待排期",
      "reach": 27,
      "impact": 2,
      "confidence": 0.9,
      "effort": 1.5,
      "acceptance": [
        "初次排查展示 HDMI 检查步骤。",
        "重连无效后联系服务台，原房间号随交接说明保留。"
      ],
      "score": "32.40",
      "unique": 2,
      "feedback": [
        {
          "id": "F07",
          "demand": "PM-04",
          "reporter": "U06",
          "channel": "内测",
          "note": "转人工后我又填了一次 A301。"
        },
        {
          "id": "F08",
          "demand": "PM-04",
          "reporter": "U07",
          "channel": "服务台",
          "note": "投影没画面，想先自己排查一下。"
        }
      ]
    },
    {
      "id": "PM-05",
      "title": "合并多次反馈，保留独立反馈人数量",
      "bucket": "已验收",
      "reach": 18,
      "impact": 1,
      "confidence": 0.8,
      "effort": 1,
      "acceptance": [
        "同一个反馈人的两条相同需求只记一人。",
        "再次导入后保持一张需求卡。"
      ],
      "score": "14.40",
      "unique": 1,
      "feedback": [
        {
          "id": "F09",
          "demand": "PM-05",
          "reporter": "U08",
          "channel": "访谈",
          "note": "同一个问题在两个群都报了，汇总被当成两个人。"
        }
      ]
    },
    {
      "id": "PM-06",
      "title": "增加晚间预约的通知提醒",
      "bucket": "需求池",
      "reach": 20,
      "impact": 1,
      "confidence": 0.45,
      "effort": 3,
      "acceptance": [
        "明确接收渠道和提前提醒时长后，再安排验证。"
      ],
      "score": "3.00",
      "unique": 1,
      "feedback": [
        {
          "id": "F10",
          "demand": "PM-06",
          "reporter": "U09",
          "channel": "问卷",
          "note": "晚间预约之前如果能提醒就好了。"
        }
      ]
    }
  ]
};
