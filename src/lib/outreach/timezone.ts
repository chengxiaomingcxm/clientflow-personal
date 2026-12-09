/**
 * 供应商所在地时区推断与 B2B 冷邮件最佳发送时间建议引擎（纯函数，前后端共用）。
 *
 * 特性：
 *  1. 零外部时区包依赖，完全基于标准 `Intl.DateTimeFormat`，自动随系统 IANA 库处理夏令时/冬令时；
 *  2. 支持三层推断优先级：`location` 文本 > 国别域名后缀（ccTLD） > 官网摘要地点关键词；
 *  3. 按收件方当地时间给出 B2B 冷邮件发送评分（`optimal` / `good` / `wait`），并双向换算为
 *     用户本地时区的可发送时段与 Foxmail 定时发送时间（`YYYY-MM-DD HH:mm`）。
 */

export type TimezoneResolutionSource = "location" | "domain_tld" | "website_text";
export type TimezoneConfidence = "high" | "medium" | "low";

export type ResolvedTimezone = {
  timeZone: string;
  regionLabelZh: string;
  regionLabelEn: string;
  source: TimezoneResolutionSource;
  confidence: TimezoneConfidence;
};

export type SendWindowStatus = "optimal" | "good" | "wait";

export type SendTimeRecommendation = {
  resolved: ResolvedTimezone;
  status: SendWindowStatus;
  recipientClockTime: string;
  recipientTimeFormatted: string;
  recipientUtcOffsetLabel: string;
  offsetDiffMinutes: number;
  offsetDiffLabel: string;
  headline: string;
  reason: string;
  recommendedWindowRecipient: string;
  recommendedWindowUser: string;
  foxmailScheduleAt: string;
  foxmailScheduleTip: string;
  nextWindowStartUtcIso: string;
  minutesUntilOptimal: number;
  isWeekdayPrimeDay: boolean;
};

type TimezoneRule = {
  timeZone: string;
  regionLabelZh: string;
  regionLabelEn: string;
  keywords: string[];
};

/**
 * 全球主要设计机构聚集城市/都市圈规则（优先于州省与国家兜底，确保多时区国家城市定位精准）。
 */
const CITY_TIMEZONE_RULES: TimezoneRule[] = [
  // 美国东部时区
  {
    timeZone: "America/New_York",
    regionLabelZh: "美国东部（纽约等）",
    regionLabelEn: "US East (New York)",
    keywords: [
      "new york",
      "nyc",
      "manhattan",
      "brooklyn",
      "boston",
      "philadelphia",
      "washington dc",
      "washington, dc",
      "washington d.c.",
      "atlanta",
      "miami",
      "orlando",
      "charlotte",
      "raleigh",
      "pittsburgh",
      "detroit",
      "baltimore",
      "columbus",
      "indianapolis",
      "cleveland",
      "tampa",
      "jacksonville",
      "纽约",
      "波士顿",
      "华盛顿",
      "迈阿密",
      "亚特兰大",
      "费城",
    ],
  },
  // 美国中部时区
  {
    timeZone: "America/Chicago",
    regionLabelZh: "美国中部（芝加哥/奥斯汀）",
    regionLabelEn: "US Central (Chicago / Austin)",
    keywords: [
      "chicago",
      "austin",
      "dallas",
      "houston",
      "san antonio",
      "nashville",
      "minneapolis",
      "new orleans",
      "kansas city",
      "st. louis",
      "st louis",
      "milwaukee",
      "madison",
      "omaha",
      "芝加哥",
      "奥斯汀",
      "达拉斯",
      "休斯顿",
      "纳什维尔",
    ],
  },
  // 美国山地时区（凤凰城/亚利桑那全年无夏令时，需排在 Denver 之前或独立匹配）
  {
    timeZone: "America/Phoenix",
    regionLabelZh: "美国亚利桑那（凤凰城）",
    regionLabelEn: "US Arizona (Phoenix)",
    keywords: ["phoenix", "scottsdale", "tucson", "tempe", "凤凰城", "菲尼克斯"],
  },
  {
    timeZone: "America/Denver",
    regionLabelZh: "美国山地（丹佛等）",
    regionLabelEn: "US Mountain (Denver)",
    keywords: [
      "denver",
      "boulder",
      "salt lake city",
      "albuquerque",
      "colorado springs",
      "丹佛",
      "盐湖城",
    ],
  },
  // 美国太平洋时区
  {
    timeZone: "America/Los_Angeles",
    regionLabelZh: "美国西部（旧金山/洛杉矶/西雅图）",
    regionLabelEn: "US Pacific (SF / LA / Seattle)",
    keywords: [
      "san francisco",
      "los angeles",
      "seattle",
      "portland",
      "san diego",
      "san jose",
      "silicon valley",
      "palo alto",
      "santa monica",
      "irvine",
      "sacramento",
      "las vegas",
      "bellevue",
      "oakland",
      "berkeley",
      "venice beach",
      "旧金山",
      "圣弗朗西斯科",
      "洛杉矶",
      "西雅图",
      "波特兰",
      "圣迭戈",
      "圣何塞",
      "硅谷",
      "拉斯维加斯",
    ],
  },
  {
    timeZone: "America/Anchorage",
    regionLabelZh: "美国阿拉斯加",
    regionLabelEn: "US Alaska",
    keywords: ["anchorage", "alaska", "安克雷奇", "阿拉斯加"],
  },
  {
    timeZone: "Pacific/Honolulu",
    regionLabelZh: "美国夏威夷",
    regionLabelEn: "US Hawaii",
    keywords: ["honolulu", "hawaii", "火奴鲁鲁", "檀香山", "夏威夷"],
  },
  // 加拿大
  {
    timeZone: "America/Toronto",
    regionLabelZh: "加拿大东部（多伦多/蒙特利尔）",
    regionLabelEn: "Canada East (Toronto / Montreal)",
    keywords: [
      "toronto",
      "montreal",
      "montréal",
      "ottawa",
      "waterloo",
      "quebec",
      "québec",
      "mississauga",
      "多伦多",
      "蒙特利尔",
      "渥太华",
    ],
  },
  {
    timeZone: "America/Vancouver",
    regionLabelZh: "加拿大西部（温哥华）",
    regionLabelEn: "Canada Pacific (Vancouver)",
    keywords: ["vancouver", "victoria, bc", "burnaby", "温哥华"],
  },
  {
    timeZone: "America/Edmonton",
    regionLabelZh: "加拿大山地（卡尔加里）",
    regionLabelEn: "Canada Mountain (Calgary)",
    keywords: ["calgary", "edmonton", "卡尔加里", "埃德蒙顿"],
  },
  {
    timeZone: "America/Winnipeg",
    regionLabelZh: "加拿大中部（温尼伯）",
    regionLabelEn: "Canada Central (Winnipeg)",
    keywords: ["winnipeg", "温尼伯"],
  },
  {
    timeZone: "America/Halifax",
    regionLabelZh: "加拿大大西洋（哈利法克斯）",
    regionLabelEn: "Canada Atlantic (Halifax)",
    keywords: ["halifax", "哈利法克斯"],
  },
  // 英国 & 爱尔兰
  {
    timeZone: "Europe/London",
    regionLabelZh: "英国（伦敦等）",
    regionLabelEn: "UK (London)",
    keywords: [
      "london",
      "manchester",
      "bristol",
      "edinburgh",
      "glasgow",
      "leeds",
      "birmingham",
      "brighton",
      "cambridge",
      "oxford",
      "liverpool",
      "sheffield",
      "belfast",
      "cardiff",
      "shoreditch",
      "soho, london",
      "伦敦",
      "曼彻斯特",
      "爱丁堡",
      "格拉斯哥",
      "布里斯托",
    ],
  },
  {
    timeZone: "Europe/Dublin",
    regionLabelZh: "爱尔兰（都柏林）",
    regionLabelEn: "Ireland (Dublin)",
    keywords: ["dublin", "cork", "galway", "都柏林", "爱尔兰"],
  },
  // 欧洲大陆
  {
    timeZone: "Europe/Berlin",
    regionLabelZh: "德国（柏林/慕尼黑）",
    regionLabelEn: "Germany (Berlin / Munich)",
    keywords: [
      "berlin",
      "munich",
      "münchen",
      "hamburg",
      "frankfurt",
      "cologne",
      "köln",
      "stuttgart",
      "dusseldorf",
      "düsseldorf",
      "leipzig",
      "柏林",
      "慕尼黑",
      "汉堡",
      "法兰克福",
      "科隆",
    ],
  },
  {
    timeZone: "Europe/Paris",
    regionLabelZh: "法国（巴黎等）",
    regionLabelEn: "France (Paris)",
    keywords: ["paris", "lyon", "marseille", "bordeaux", "nantes", "toulouse", "巴黎", "里昂"],
  },
  {
    timeZone: "Europe/Amsterdam",
    regionLabelZh: "荷兰（阿姆斯特丹）",
    regionLabelEn: "Netherlands (Amsterdam)",
    keywords: [
      "amsterdam",
      "rotterdam",
      "utrecht",
      "eindhoven",
      "the hague",
      "阿姆斯特丹",
      "鹿特丹",
    ],
  },
  {
    timeZone: "Europe/Zurich",
    regionLabelZh: "瑞士（苏黎世/日内瓦）",
    regionLabelEn: "Switzerland (Zurich / Geneva)",
    keywords: [
      "zurich",
      "zürich",
      "geneva",
      "genève",
      "basel",
      "lausanne",
      "bern",
      "苏黎世",
      "日内瓦",
    ],
  },
  {
    timeZone: "Europe/Madrid",
    regionLabelZh: "西班牙（马德里/巴塞罗那）",
    regionLabelEn: "Spain (Madrid / Barcelona)",
    keywords: ["madrid", "barcelona", "valencia", "seville", "bilbao", "马德里", "巴塞罗那"],
  },
  {
    timeZone: "Europe/Lisbon",
    regionLabelZh: "葡萄牙（里斯本/波尔图）",
    regionLabelEn: "Portugal (Lisbon / Porto)",
    keywords: ["lisbon", "lisboa", "porto", "里斯本", "波尔图"],
  },
  {
    timeZone: "Europe/Rome",
    regionLabelZh: "意大利（米兰/罗马）",
    regionLabelEn: "Italy (Milan / Rome)",
    keywords: [
      "milan",
      "milano",
      "rome",
      "roma",
      "turin",
      "torino",
      "florence",
      "bologna",
      "米兰",
      "罗马",
    ],
  },
  {
    timeZone: "Europe/Vienna",
    regionLabelZh: "奥地利（维也纳）",
    regionLabelEn: "Austria (Vienna)",
    keywords: ["vienna", "wien", "salzburg", "graz", "维也纳"],
  },
  {
    timeZone: "Europe/Brussels",
    regionLabelZh: "比利时（布鲁塞尔）",
    regionLabelEn: "Belgium (Brussels)",
    keywords: ["brussels", "bruxelles", "antwerp", "ghent", "布鲁塞尔", "安特卫普"],
  },
  {
    timeZone: "Europe/Luxembourg",
    regionLabelZh: "卢森堡",
    regionLabelEn: "Luxembourg",
    keywords: ["luxembourg", "卢森堡"],
  },
  {
    timeZone: "Europe/Stockholm",
    regionLabelZh: "瑞典（斯德哥尔摩）",
    regionLabelEn: "Sweden (Stockholm)",
    keywords: ["stockholm", "gothenburg", "göteborg", "malmo", "malmö", "斯德哥尔摩"],
  },
  {
    timeZone: "Europe/Copenhagen",
    regionLabelZh: "丹麦（哥本哈根）",
    regionLabelEn: "Denmark (Copenhagen)",
    keywords: ["copenhagen", "københavn", "aarhus", "哥本哈根"],
  },
  {
    timeZone: "Europe/Oslo",
    regionLabelZh: "挪威（奥斯陆）",
    regionLabelEn: "Norway (Oslo)",
    keywords: ["oslo", "bergen", "trondheim", "奥斯陆"],
  },
  {
    timeZone: "Europe/Helsinki",
    regionLabelZh: "芬兰（赫尔辛基）",
    regionLabelEn: "Finland (Helsinki)",
    keywords: ["helsinki", "tampere", "espoo", "赫尔辛基"],
  },
  {
    timeZone: "Europe/Warsaw",
    regionLabelZh: "波兰（华沙/克拉科夫）",
    regionLabelEn: "Poland (Warsaw / Krakow)",
    keywords: [
      "warsaw",
      "warszawa",
      "krakow",
      "kraków",
      "wroclaw",
      "gdansk",
      "poznan",
      "华沙",
      "克拉科夫",
    ],
  },
  {
    timeZone: "Europe/Prague",
    regionLabelZh: "捷克（布拉格）",
    regionLabelEn: "Czechia (Prague)",
    keywords: ["prague", "praha", "brno", "布拉格"],
  },
  {
    timeZone: "Europe/Budapest",
    regionLabelZh: "匈牙利（布达佩斯）",
    regionLabelEn: "Hungary (Budapest)",
    keywords: ["budapest", "布达佩斯"],
  },
  {
    timeZone: "Europe/Bucharest",
    regionLabelZh: "罗马尼亚（布加勒斯特）",
    regionLabelEn: "Romania (Bucharest)",
    keywords: ["bucharest", "cluj", "timisoara", "布加勒斯特"],
  },
  {
    timeZone: "Europe/Sofia",
    regionLabelZh: "保加利亚（索非亚）",
    regionLabelEn: "Bulgaria (Sofia)",
    keywords: ["sofia", "索非亚"],
  },
  {
    timeZone: "Europe/Athens",
    regionLabelZh: "希腊（雅典）",
    regionLabelEn: "Greece (Athens)",
    keywords: ["athens", "thessaloniki", "雅典"],
  },
  {
    timeZone: "Europe/Tallinn",
    regionLabelZh: "爱沙尼亚（塔林）",
    regionLabelEn: "Estonia (Tallinn)",
    keywords: ["tallinn", "塔林"],
  },
  {
    timeZone: "Europe/Riga",
    regionLabelZh: "拉脱维亚（里加）",
    regionLabelEn: "Latvia (Riga)",
    keywords: ["riga", "里加"],
  },
  {
    timeZone: "Europe/Vilnius",
    regionLabelZh: "立陶宛（维尔纽斯）",
    regionLabelEn: "Lithuania (Vilnius)",
    keywords: ["vilnius", "维尔纽斯"],
  },
  {
    timeZone: "Europe/Kyiv",
    regionLabelZh: "乌克兰（基辅）",
    regionLabelEn: "Ukraine (Kyiv)",
    keywords: ["kyiv", "kiev", "lviv", "kharkiv", "odessa", "基辅", "利沃夫"],
  },
  {
    timeZone: "Europe/Belgrade",
    regionLabelZh: "塞尔维亚（贝尔格莱德）",
    regionLabelEn: "Serbia (Belgrade)",
    keywords: ["belgrade", "novi sad", "贝尔格莱德"],
  },
  {
    timeZone: "Europe/Zagreb",
    regionLabelZh: "克罗地亚（萨格勒布）",
    regionLabelEn: "Croatia (Zagreb)",
    keywords: ["zagreb", "萨格勒布"],
  },
  // 中东 & 非洲
  {
    timeZone: "Europe/Istanbul",
    regionLabelZh: "土耳其（伊斯坦布尔）",
    regionLabelEn: "Turkey (Istanbul)",
    keywords: ["istanbul", "ankara", "izmir", "伊斯坦布尔"],
  },
  {
    timeZone: "Asia/Dubai",
    regionLabelZh: "阿联酋（迪拜/阿布扎比）",
    regionLabelEn: "UAE (Dubai)",
    keywords: ["dubai", "abu dhabi", "sharjah", "迪拜", "阿布扎比"],
  },
  {
    timeZone: "Asia/Jerusalem",
    regionLabelZh: "以色列（特拉维夫）",
    regionLabelEn: "Israel (Tel Aviv)",
    keywords: ["tel aviv", "jerusalem", "haifa", "herzliya", "特拉维夫", "耶路撒冷"],
  },
  {
    timeZone: "Asia/Riyadh",
    regionLabelZh: "沙特（利雅得）",
    regionLabelEn: "Saudi Arabia (Riyadh)",
    keywords: ["riyadh", "jeddah", "利雅得"],
  },
  {
    timeZone: "Asia/Qatar",
    regionLabelZh: "卡塔尔（多哈）",
    regionLabelEn: "Qatar (Doha)",
    keywords: ["doha", "多哈"],
  },
  {
    timeZone: "Africa/Johannesburg",
    regionLabelZh: "南非（开普敦/约翰内斯堡）",
    regionLabelEn: "South Africa (Cape Town)",
    keywords: ["cape town", "johannesburg", "pretoria", "durban", "开普敦", "约翰内斯堡"],
  },
  {
    timeZone: "Africa/Cairo",
    regionLabelZh: "埃及（开罗）",
    regionLabelEn: "Egypt (Cairo)",
    keywords: ["cairo", "开罗"],
  },
  {
    timeZone: "Africa/Nairobi",
    regionLabelZh: "肯尼亚（内罗毕）",
    regionLabelEn: "Kenya (Nairobi)",
    keywords: ["nairobi", "内罗毕"],
  },
  {
    timeZone: "Africa/Lagos",
    regionLabelZh: "尼日利亚（拉各斯）",
    regionLabelEn: "Nigeria (Lagos)",
    keywords: ["lagos", "拉各斯"],
  },
  // 亚太
  {
    timeZone: "Asia/Shanghai",
    regionLabelZh: "中国内地（北京/上海/深圳）",
    regionLabelEn: "China (Shanghai / Beijing)",
    keywords: [
      "beijing",
      "shanghai",
      "shenzhen",
      "guangzhou",
      "hangzhou",
      "chengdu",
      "nanjing",
      "suzhou",
      "wuhan",
      "xi'an",
      "xian",
      "chongqing",
      "xiamen",
      "qingdao",
      "ningbo",
      "北京",
      "上海",
      "深圳",
      "广州",
      "杭州",
      "成都",
      "南京",
      "苏州",
      "武汉",
      "西安",
      "重庆",
      "厦门",
    ],
  },
  {
    timeZone: "Asia/Hong_Kong",
    regionLabelZh: "中国香港",
    regionLabelEn: "Hong Kong",
    keywords: ["hong kong", "hongkong", "香港"],
  },
  {
    timeZone: "Asia/Taipei",
    regionLabelZh: "中国台湾（台北）",
    regionLabelEn: "Taiwan (Taipei)",
    keywords: ["taipei", "taichung", "kaohsiung", "taiwan", "台北", "臺北", "台中", "高雄", "台湾"],
  },
  {
    timeZone: "Asia/Singapore",
    regionLabelZh: "新加坡",
    regionLabelEn: "Singapore",
    keywords: ["singapore", "新加坡"],
  },
  {
    timeZone: "Asia/Tokyo",
    regionLabelZh: "日本（东京/大阪）",
    regionLabelEn: "Japan (Tokyo / Osaka)",
    keywords: [
      "tokyo",
      "osaka",
      "kyoto",
      "yokohama",
      "fukuoka",
      "sapporo",
      "nagoya",
      "东京",
      "大阪",
      "京都",
    ],
  },
  {
    timeZone: "Asia/Seoul",
    regionLabelZh: "韩国（首尔/釜山）",
    regionLabelEn: "South Korea (Seoul)",
    keywords: ["seoul", "busan", "incheon", "pangyo", "首尔", "釜山"],
  },
  {
    timeZone: "Asia/Kolkata",
    regionLabelZh: "印度（班加罗尔/孟买）",
    regionLabelEn: "India (Bengaluru / Mumbai)",
    keywords: [
      "bengaluru",
      "bangalore",
      "mumbai",
      "new delhi",
      "delhi",
      "hyderabad",
      "pune",
      "chennai",
      "gurgaon",
      "gurugram",
      "noida",
      "kolkata",
      "ahmedabad",
      "班加罗尔",
      "孟买",
      "新德里",
      "海得拉巴",
      "浦那",
    ],
  },
  {
    timeZone: "Asia/Bangkok",
    regionLabelZh: "泰国（曼谷）",
    regionLabelEn: "Thailand (Bangkok)",
    keywords: ["bangkok", "chiang mai", "曼谷", "清迈"],
  },
  {
    timeZone: "Asia/Ho_Chi_Minh",
    regionLabelZh: "越南（胡志明/河内）",
    regionLabelEn: "Vietnam (HCMC / Hanoi)",
    keywords: ["ho chi minh", "saigon", "hanoi", "da nang", "胡志明", "河内"],
  },
  {
    timeZone: "Asia/Jakarta",
    regionLabelZh: "印度尼西亚（雅加达）",
    regionLabelEn: "Indonesia (Jakarta)",
    keywords: ["jakarta", "bali", "bandung", "雅加达", "巴厘岛"],
  },
  {
    timeZone: "Asia/Kuala_Lumpur",
    regionLabelZh: "马来西亚（吉隆坡）",
    regionLabelEn: "Malaysia (Kuala Lumpur)",
    keywords: ["kuala lumpur", "penang", "吉隆坡", "槟城"],
  },
  {
    timeZone: "Asia/Manila",
    regionLabelZh: "菲律宾（马尼拉）",
    regionLabelEn: "Philippines (Manila)",
    keywords: ["manila", "makati", "cebu", "马尼拉"],
  },
  // 澳新
  {
    timeZone: "Australia/Sydney",
    regionLabelZh: "澳大利亚东部（悉尼/墨尔本）",
    regionLabelEn: "Australia East (Sydney / Melbourne)",
    keywords: [
      "sydney",
      "melbourne",
      "canberra",
      "hobart",
      "new south wales",
      "悉尼",
      "墨尔本",
      "堪培拉",
    ],
  },
  {
    timeZone: "Australia/Brisbane",
    regionLabelZh: "澳大利亚昆士兰（布里斯班）",
    regionLabelEn: "Australia QLD (Brisbane)",
    keywords: ["brisbane", "gold coast", "sunshine coast", "queensland", "布里斯班"],
  },
  {
    timeZone: "Australia/Adelaide",
    regionLabelZh: "南澳大利亚（阿德莱德）",
    regionLabelEn: "Australia SA (Adelaide)",
    keywords: ["adelaide", "south australia", "阿德莱德"],
  },
  {
    timeZone: "Australia/Perth",
    regionLabelZh: "西澳大利亚（珀斯）",
    regionLabelEn: "Australia WA (Perth)",
    keywords: ["perth", "western australia", "珀斯"],
  },
  {
    timeZone: "Pacific/Auckland",
    regionLabelZh: "新西兰（奥克兰/惠灵顿）",
    regionLabelEn: "New Zealand (Auckland)",
    keywords: ["auckland", "wellington", "christchurch", "queenstown", "奥克兰", "惠灵顿"],
  },
  // 拉丁美洲
  {
    timeZone: "America/Sao_Paulo",
    regionLabelZh: "巴西（圣保罗/里约）",
    regionLabelEn: "Brazil (São Paulo)",
    keywords: [
      "sao paulo",
      "são paulo",
      "rio de janeiro",
      "curitiba",
      "belo horizonte",
      "florianopolis",
      "florianópolis",
      "圣保罗",
      "里约",
    ],
  },
  {
    timeZone: "America/Argentina/Buenos_Aires",
    regionLabelZh: "阿根廷（布宜诺斯艾利斯）",
    regionLabelEn: "Argentina (Buenos Aires)",
    keywords: ["buenos aires", "cordoba", "córdoba", "布宜诺斯艾利斯"],
  },
  {
    timeZone: "America/Mexico_City",
    regionLabelZh: "墨西哥（墨西哥城）",
    regionLabelEn: "Mexico (Mexico City)",
    keywords: ["mexico city", "ciudad de mexico", "cdmx", "guadalajara", "monterrey", "墨西哥城"],
  },
  {
    timeZone: "America/Bogota",
    regionLabelZh: "哥伦比亚（波哥大）",
    regionLabelEn: "Colombia (Bogotá)",
    keywords: ["bogota", "bogotá", "medellin", "medellín", "波哥大", "麦德林"],
  },
  {
    timeZone: "America/Santiago",
    regionLabelZh: "智利（圣地亚哥）",
    regionLabelEn: "Chile (Santiago)",
    keywords: ["santiago, chile", "santiago de chile", "智利圣地亚哥"],
  },
  {
    timeZone: "America/Lima",
    regionLabelZh: "秘鲁（利马）",
    regionLabelEn: "Peru (Lima)",
    keywords: ["lima, peru", "利马"],
  },
];

/**
 * 州/省全称规则（在城市之后、国家之前匹配）。
 */
const STATE_PROVINCE_RULES: TimezoneRule[] = [
  // 加拿大省份（放在美国州之前，避免 Ontario, CA 误判为加州）
  {
    timeZone: "America/Toronto",
    regionLabelZh: "加拿大安大略/魁北克",
    regionLabelEn: "Canada (ON / QC)",
    keywords: ["ontario", "quebec", "québec"],
  },
  {
    timeZone: "America/Vancouver",
    regionLabelZh: "加拿大不列颠哥伦比亚",
    regionLabelEn: "Canada (British Columbia)",
    keywords: ["british columbia"],
  },
  {
    timeZone: "America/Edmonton",
    regionLabelZh: "加拿大阿尔伯塔",
    regionLabelEn: "Canada (Alberta)",
    keywords: ["alberta"],
  },
  // 美国主要州全称
  {
    timeZone: "America/Los_Angeles",
    regionLabelZh: "美国太平洋时区",
    regionLabelEn: "US Pacific",
    keywords: [
      "california",
      "oregon",
      "washington state",
      "nevada",
      "加利福尼亚",
      "加州",
      "俄勒冈",
    ],
  },
  {
    timeZone: "America/Phoenix",
    regionLabelZh: "美国亚利桑那州",
    regionLabelEn: "US Arizona",
    keywords: ["arizona", "亚利桑那"],
  },
  {
    timeZone: "America/Denver",
    regionLabelZh: "美国山地时区",
    regionLabelEn: "US Mountain",
    keywords: ["colorado", "utah", "new mexico", "montana", "wyoming", "idaho", "科罗拉多", "犹他"],
  },
  {
    timeZone: "America/Chicago",
    regionLabelZh: "美国中部时区",
    regionLabelEn: "US Central",
    keywords: [
      "texas",
      "illinois",
      "minnesota",
      "wisconsin",
      "missouri",
      "tennessee",
      "louisiana",
      "oklahoma",
      "kansas",
      "iowa",
      "nebraska",
      "alabama",
      "arkansas",
      "得克萨斯",
      "德州",
      "伊利诺伊",
    ],
  },
  {
    timeZone: "America/New_York",
    regionLabelZh: "美国东部时区",
    regionLabelEn: "US East",
    keywords: [
      "new york state",
      "massachusetts",
      "florida",
      "north carolina",
      "south carolina",
      "virginia",
      "new jersey",
      "pennsylvania",
      "michigan",
      "ohio",
      "indiana",
      "connecticut",
      "maryland",
      "delaware",
      "vermont",
      "maine",
      "new hampshire",
      "rhode island",
      "佛罗里达",
      "马萨诸塞",
      "麻省",
      "新泽西",
      "宾夕法尼亚",
      "弗吉尼亚",
    ],
  },
];

/**
 * 安全的加拿大两字母省缩写（仅匹配逗号后大写字母，如 `Victoria, BC`）。
 */
const CANADA_PROVINCE_ABBR_MAP: Record<string, { timeZone: string; zh: string; en: string }> = {
  ON: { timeZone: "America/Toronto", zh: "加拿大安大略省", en: "Canada (ON)" },
  QC: { timeZone: "America/Toronto", zh: "加拿大魁北克省", en: "Canada (QC)" },
  BC: { timeZone: "America/Vancouver", zh: "加拿大 BC 省", en: "Canada (BC)" },
  AB: { timeZone: "America/Edmonton", zh: "加拿大阿尔伯塔省", en: "Canada (AB)" },
  MB: { timeZone: "America/Winnipeg", zh: "加拿大曼尼托巴省", en: "Canada (MB)" },
  NS: { timeZone: "America/Halifax", zh: "加拿大新斯科舍省", en: "Canada (NS)" },
};

/**
 * 安全的美国两字母州缩写映射。
 * 注意：故意不包含 `DE`（避免 `Berlin, DE` 被误认为特拉华州）与 `WA/CA` 外容易和国家码冲突的歧义码；
 * 且仅在匹配 `, XX` 大写缩写形式时生效，杜绝将英文介词 `in` / `or` 误判为州名。
 */
const US_STATE_ABBR_MAP: Record<string, { timeZone: string; zh: string; en: string }> = {
  // 美东
  CT: { timeZone: "America/New_York", zh: "美国东部（CT）", en: "US East (CT)" },
  DC: { timeZone: "America/New_York", zh: "美国华盛顿特区", en: "US (DC)" },
  FL: { timeZone: "America/New_York", zh: "美国东部（FL）", en: "US East (FL)" },
  GA: { timeZone: "America/New_York", zh: "美国东部（GA）", en: "US East (GA)" },
  IN: { timeZone: "America/New_York", zh: "美国东部（IN）", en: "US East (IN)" },
  KY: { timeZone: "America/New_York", zh: "美国东部（KY）", en: "US East (KY)" },
  MA: { timeZone: "America/New_York", zh: "美国东部（MA）", en: "US East (MA)" },
  MD: { timeZone: "America/New_York", zh: "美国东部（MD）", en: "US East (MD)" },
  ME: { timeZone: "America/New_York", zh: "美国东部（ME）", en: "US East (ME)" },
  MI: { timeZone: "America/New_York", zh: "美国东部（MI）", en: "US East (MI)" },
  NC: { timeZone: "America/New_York", zh: "美国东部（NC）", en: "US East (NC)" },
  NH: { timeZone: "America/New_York", zh: "美国东部（NH）", en: "US East (NH)" },
  NJ: { timeZone: "America/New_York", zh: "美国东部（NJ）", en: "US East (NJ)" },
  NY: { timeZone: "America/New_York", zh: "美国东部（NY）", en: "US East (NY)" },
  OH: { timeZone: "America/New_York", zh: "美国东部（OH）", en: "US East (OH)" },
  PA: { timeZone: "America/New_York", zh: "美国东部（PA）", en: "US East (PA)" },
  RI: { timeZone: "America/New_York", zh: "美国东部（RI）", en: "US East (RI)" },
  SC: { timeZone: "America/New_York", zh: "美国东部（SC）", en: "US East (SC)" },
  VA: { timeZone: "America/New_York", zh: "美国东部（VA）", en: "US East (VA)" },
  VT: { timeZone: "America/New_York", zh: "美国东部（VT）", en: "US East (VT)" },
  WV: { timeZone: "America/New_York", zh: "美国东部（WV）", en: "US East (WV)" },
  // 美中
  AL: { timeZone: "America/Chicago", zh: "美国中部（AL）", en: "US Central (AL)" },
  AR: { timeZone: "America/Chicago", zh: "美国中部（AR）", en: "US Central (AR)" },
  IA: { timeZone: "America/Chicago", zh: "美国中部（IA）", en: "US Central (IA)" },
  IL: { timeZone: "America/Chicago", zh: "美国中部（IL）", en: "US Central (IL)" },
  KS: { timeZone: "America/Chicago", zh: "美国中部（KS）", en: "US Central (KS)" },
  LA: { timeZone: "America/Chicago", zh: "美国中部（LA）", en: "US Central (LA)" },
  MN: { timeZone: "America/Chicago", zh: "美国中部（MN）", en: "US Central (MN)" },
  MO: { timeZone: "America/Chicago", zh: "美国中部（MO）", en: "US Central (MO)" },
  MS: { timeZone: "America/Chicago", zh: "美国中部（MS）", en: "US Central (MS)" },
  ND: { timeZone: "America/Chicago", zh: "美国中部（ND）", en: "US Central (ND)" },
  NE: { timeZone: "America/Chicago", zh: "美国中部（NE）", en: "US Central (NE)" },
  OK: { timeZone: "America/Chicago", zh: "美国中部（OK）", en: "US Central (OK)" },
  SD: { timeZone: "America/Chicago", zh: "美国中部（SD）", en: "US Central (SD)" },
  TN: { timeZone: "America/Chicago", zh: "美国中部（TN）", en: "US Central (TN)" },
  TX: { timeZone: "America/Chicago", zh: "美国中部（TX）", en: "US Central (TX)" },
  WI: { timeZone: "America/Chicago", zh: "美国中部（WI）", en: "US Central (WI)" },
  // 美山 / 亚利桑那
  AZ: { timeZone: "America/Phoenix", zh: "美国亚利桑那（AZ）", en: "US Arizona (AZ)" },
  CO: { timeZone: "America/Denver", zh: "美国山地（CO）", en: "US Mountain (CO)" },
  ID: { timeZone: "America/Denver", zh: "美国山地（ID）", en: "US Mountain (ID)" },
  MT: { timeZone: "America/Denver", zh: "美国山地（MT）", en: "US Mountain (MT)" },
  NM: { timeZone: "America/Denver", zh: "美国山地（NM）", en: "US Mountain (NM)" },
  UT: { timeZone: "America/Denver", zh: "美国山地（UT）", en: "US Mountain (UT)" },
  WY: { timeZone: "America/Denver", zh: "美国山地（WY）", en: "US Mountain (WY)" },
  // 美西
  CA: { timeZone: "America/Los_Angeles", zh: "美国加州（CA）", en: "US Pacific (CA)" },
  NV: { timeZone: "America/Los_Angeles", zh: "美国西部（NV）", en: "US Pacific (NV)" },
  OR: { timeZone: "America/Los_Angeles", zh: "美国俄勒冈（OR）", en: "US Pacific (OR)" },
  WA: { timeZone: "America/Los_Angeles", zh: "美国华盛顿州（WA）", en: "US Pacific (WA)" },
  // 阿拉斯加 / 夏威夷
  AK: { timeZone: "America/Anchorage", zh: "美国阿拉斯加（AK）", en: "US Alaska (AK)" },
  HI: { timeZone: "Pacific/Honolulu", zh: "美国夏威夷（HI）", en: "US Hawaii (HI)" },
};

type CountryRule = TimezoneRule & {
  confidence: TimezoneConfidence;
};

/**
 * 国家名称规则（必须在城市与州省之后作为兜底）。
 */
const COUNTRY_RULES: CountryRule[] = [
  {
    timeZone: "Europe/London",
    regionLabelZh: "英国",
    regionLabelEn: "United Kingdom",
    confidence: "high",
    keywords: ["united kingdom", "great britain", "england", "scotland", "wales", "uk", "英国"],
  },
  {
    timeZone: "Europe/Dublin",
    regionLabelZh: "爱尔兰",
    regionLabelEn: "Ireland",
    confidence: "high",
    keywords: ["ireland", "爱尔兰"],
  },
  {
    timeZone: "Europe/Berlin",
    regionLabelZh: "德国",
    regionLabelEn: "Germany",
    confidence: "high",
    keywords: ["germany", "deutschland", "德国"],
  },
  {
    timeZone: "Europe/Paris",
    regionLabelZh: "法国",
    regionLabelEn: "France",
    confidence: "high",
    keywords: ["france", "法国"],
  },
  {
    timeZone: "Europe/Amsterdam",
    regionLabelZh: "荷兰",
    regionLabelEn: "Netherlands",
    confidence: "high",
    keywords: ["netherlands", "the netherlands", "holland", "荷兰"],
  },
  {
    timeZone: "Europe/Zurich",
    regionLabelZh: "瑞士",
    regionLabelEn: "Switzerland",
    confidence: "high",
    keywords: ["switzerland", "schweiz", "suisse", "瑞士"],
  },
  {
    timeZone: "Europe/Madrid",
    regionLabelZh: "西班牙",
    regionLabelEn: "Spain",
    confidence: "high",
    keywords: ["spain", "españa", "espana", "西班牙"],
  },
  {
    timeZone: "Europe/Lisbon",
    regionLabelZh: "葡萄牙",
    regionLabelEn: "Portugal",
    confidence: "high",
    keywords: ["portugal", "葡萄牙"],
  },
  {
    timeZone: "Europe/Rome",
    regionLabelZh: "意大利",
    regionLabelEn: "Italy",
    confidence: "high",
    keywords: ["italy", "italia", "意大利"],
  },
  {
    timeZone: "Europe/Vienna",
    regionLabelZh: "奥地利",
    regionLabelEn: "Austria",
    confidence: "high",
    keywords: ["austria", "österreich", "osterreich", "奥地利"],
  },
  {
    timeZone: "Europe/Brussels",
    regionLabelZh: "比利时",
    regionLabelEn: "Belgium",
    confidence: "high",
    keywords: ["belgium", "belgië", "belgique", "比利时"],
  },
  {
    timeZone: "Europe/Stockholm",
    regionLabelZh: "瑞典",
    regionLabelEn: "Sweden",
    confidence: "high",
    keywords: ["sweden", "sverige", "瑞典"],
  },
  {
    timeZone: "Europe/Copenhagen",
    regionLabelZh: "丹麦",
    regionLabelEn: "Denmark",
    confidence: "high",
    keywords: ["denmark", "danmark", "丹麦"],
  },
  {
    timeZone: "Europe/Oslo",
    regionLabelZh: "挪威",
    regionLabelEn: "Norway",
    confidence: "high",
    keywords: ["norway", "norge", "挪威"],
  },
  {
    timeZone: "Europe/Helsinki",
    regionLabelZh: "芬兰",
    regionLabelEn: "Finland",
    confidence: "high",
    keywords: ["finland", "suomi", "芬兰"],
  },
  {
    timeZone: "Europe/Warsaw",
    regionLabelZh: "波兰",
    regionLabelEn: "Poland",
    confidence: "high",
    keywords: ["poland", "polska", "波兰"],
  },
  {
    timeZone: "Europe/Prague",
    regionLabelZh: "捷克",
    regionLabelEn: "Czechia",
    confidence: "high",
    keywords: ["czech republic", "czechia", "捷克"],
  },
  {
    timeZone: "Europe/Budapest",
    regionLabelZh: "匈牙利",
    regionLabelEn: "Hungary",
    confidence: "high",
    keywords: ["hungary", "匈牙利"],
  },
  {
    timeZone: "Europe/Bucharest",
    regionLabelZh: "罗马尼亚",
    regionLabelEn: "Romania",
    confidence: "high",
    keywords: ["romania", "罗马尼亚"],
  },
  {
    timeZone: "Europe/Kyiv",
    regionLabelZh: "乌克兰",
    regionLabelEn: "Ukraine",
    confidence: "high",
    keywords: ["ukraine", "乌克兰"],
  },
  {
    timeZone: "Europe/Athens",
    regionLabelZh: "希腊",
    regionLabelEn: "Greece",
    confidence: "high",
    keywords: ["greece", "希腊"],
  },
  {
    timeZone: "Europe/Istanbul",
    regionLabelZh: "土耳其",
    regionLabelEn: "Turkey",
    confidence: "high",
    keywords: ["turkey", "türkiye", "turkiye", "土耳其"],
  },
  {
    timeZone: "Asia/Dubai",
    regionLabelZh: "阿联酋",
    regionLabelEn: "UAE",
    confidence: "high",
    keywords: ["united arab emirates", "uae", "阿联酋"],
  },
  {
    timeZone: "Asia/Jerusalem",
    regionLabelZh: "以色列",
    regionLabelEn: "Israel",
    confidence: "high",
    keywords: ["israel", "以色列"],
  },
  {
    timeZone: "Asia/Riyadh",
    regionLabelZh: "沙特阿拉伯",
    regionLabelEn: "Saudi Arabia",
    confidence: "high",
    keywords: ["saudi arabia", "沙特"],
  },
  {
    timeZone: "Africa/Johannesburg",
    regionLabelZh: "南非",
    regionLabelEn: "South Africa",
    confidence: "high",
    keywords: ["south africa", "南非"],
  },
  {
    timeZone: "Asia/Shanghai",
    regionLabelZh: "中国内地",
    regionLabelEn: "China",
    confidence: "high",
    keywords: ["china", "mainland china", "中国"],
  },
  {
    timeZone: "Asia/Singapore",
    regionLabelZh: "新加坡",
    regionLabelEn: "Singapore",
    confidence: "high",
    keywords: ["singapore", "新加坡"],
  },
  {
    timeZone: "Asia/Tokyo",
    regionLabelZh: "日本",
    regionLabelEn: "Japan",
    confidence: "high",
    keywords: ["japan", "日本"],
  },
  {
    timeZone: "Asia/Seoul",
    regionLabelZh: "韩国",
    regionLabelEn: "South Korea",
    confidence: "high",
    keywords: ["south korea", "republic of korea", "korea", "韩国"],
  },
  {
    timeZone: "Asia/Kolkata",
    regionLabelZh: "印度",
    regionLabelEn: "India",
    confidence: "high",
    keywords: ["india", "印度"],
  },
  {
    timeZone: "Asia/Bangkok",
    regionLabelZh: "泰国",
    regionLabelEn: "Thailand",
    confidence: "high",
    keywords: ["thailand", "泰国"],
  },
  {
    timeZone: "Asia/Ho_Chi_Minh",
    regionLabelZh: "越南",
    regionLabelEn: "Vietnam",
    confidence: "high",
    keywords: ["vietnam", "viet nam", "越南"],
  },
  {
    timeZone: "Asia/Kuala_Lumpur",
    regionLabelZh: "马来西亚",
    regionLabelEn: "Malaysia",
    confidence: "high",
    keywords: ["malaysia", "马来西亚"],
  },
  {
    timeZone: "Asia/Manila",
    regionLabelZh: "菲律宾",
    regionLabelEn: "Philippines",
    confidence: "high",
    keywords: ["philippines", "菲律宾"],
  },
  {
    timeZone: "Asia/Jakarta",
    regionLabelZh: "印度尼西亚",
    regionLabelEn: "Indonesia",
    confidence: "medium",
    keywords: ["indonesia", "印度尼西亚", "印尼"],
  },
  {
    timeZone: "Pacific/Auckland",
    regionLabelZh: "新西兰",
    regionLabelEn: "New Zealand",
    confidence: "high",
    keywords: ["new zealand", "新西兰"],
  },
  {
    timeZone: "America/Mexico_City",
    regionLabelZh: "墨西哥",
    regionLabelEn: "Mexico",
    confidence: "medium",
    keywords: ["mexico", "méxico", "墨西哥"],
  },
  {
    timeZone: "America/Bogota",
    regionLabelZh: "哥伦比亚",
    regionLabelEn: "Colombia",
    confidence: "high",
    keywords: ["colombia", "哥伦比亚"],
  },
  {
    timeZone: "America/Argentina/Buenos_Aires",
    regionLabelZh: "阿根廷",
    regionLabelEn: "Argentina",
    confidence: "high",
    keywords: ["argentina", "阿根廷"],
  },
  {
    timeZone: "America/Santiago",
    regionLabelZh: "智利",
    regionLabelEn: "Chile",
    confidence: "high",
    keywords: ["chile", "智利"],
  },
  // 跨多时区大国放在最后，仅当缺少城市/州信息时兜底，置信度为 medium
  {
    timeZone: "America/New_York",
    regionLabelZh: "美国（按美东时间估算）",
    regionLabelEn: "USA (Est. US East)",
    confidence: "medium",
    keywords: ["united states", "u.s.a.", "u.s.", "usa", "america", "美国"],
  },
  {
    timeZone: "America/Toronto",
    regionLabelZh: "加拿大（按加东时间估算）",
    regionLabelEn: "Canada (Est. Toronto)",
    confidence: "medium",
    keywords: ["canada", "加拿大"],
  },
  {
    timeZone: "Australia/Sydney",
    regionLabelZh: "澳大利亚（按悉尼时间估算）",
    regionLabelEn: "Australia (Est. Sydney)",
    confidence: "medium",
    keywords: ["australia", "澳大利亚", "澳洲"],
  },
  {
    timeZone: "America/Sao_Paulo",
    regionLabelZh: "巴西（圣保罗时间）",
    regionLabelEn: "Brazil (São Paulo)",
    confidence: "medium",
    keywords: ["brazil", "brasil", "巴西"],
  },
];

/**
 * 逗号结尾的 ISO 两字母国家码映射（如 `Berlin, DE`、`Paris, FR`），用于城市未列出时的兜底。
 */
const COUNTRY_ISO_ABBR_MAP: Record<
  string,
  { timeZone: string; zh: string; en: string; confidence: TimezoneConfidence }
> = {
  UK: { timeZone: "Europe/London", zh: "英国", en: "United Kingdom", confidence: "high" },
  GB: { timeZone: "Europe/London", zh: "英国", en: "United Kingdom", confidence: "high" },
  IE: { timeZone: "Europe/Dublin", zh: "爱尔兰", en: "Ireland", confidence: "high" },
  DE: { timeZone: "Europe/Berlin", zh: "德国", en: "Germany", confidence: "high" },
  FR: { timeZone: "Europe/Paris", zh: "法国", en: "France", confidence: "high" },
  NL: { timeZone: "Europe/Amsterdam", zh: "荷兰", en: "Netherlands", confidence: "high" },
  CH: { timeZone: "Europe/Zurich", zh: "瑞士", en: "Switzerland", confidence: "high" },
  ES: { timeZone: "Europe/Madrid", zh: "西班牙", en: "Spain", confidence: "high" },
  PT: { timeZone: "Europe/Lisbon", zh: "葡萄牙", en: "Portugal", confidence: "high" },
  IT: { timeZone: "Europe/Rome", zh: "意大利", en: "Italy", confidence: "high" },
  AT: { timeZone: "Europe/Vienna", zh: "奥地利", en: "Austria", confidence: "high" },
  BE: { timeZone: "Europe/Brussels", zh: "比利时", en: "Belgium", confidence: "high" },
  SE: { timeZone: "Europe/Stockholm", zh: "瑞典", en: "Sweden", confidence: "high" },
  DK: { timeZone: "Europe/Copenhagen", zh: "丹麦", en: "Denmark", confidence: "high" },
  NO: { timeZone: "Europe/Oslo", zh: "挪威", en: "Norway", confidence: "high" },
  FI: { timeZone: "Europe/Helsinki", zh: "芬兰", en: "Finland", confidence: "high" },
  PL: { timeZone: "Europe/Warsaw", zh: "波兰", en: "Poland", confidence: "high" },
  CZ: { timeZone: "Europe/Prague", zh: "捷克", en: "Czechia", confidence: "high" },
  UA: { timeZone: "Europe/Kyiv", zh: "乌克兰", en: "Ukraine", confidence: "high" },
  SG: { timeZone: "Asia/Singapore", zh: "新加坡", en: "Singapore", confidence: "high" },
  JP: { timeZone: "Asia/Tokyo", zh: "日本", en: "Japan", confidence: "high" },
  KR: { timeZone: "Asia/Seoul", zh: "韩国", en: "South Korea", confidence: "high" },
  AU: { timeZone: "Australia/Sydney", zh: "澳大利亚", en: "Australia", confidence: "medium" },
  NZ: { timeZone: "Pacific/Auckland", zh: "新西兰", en: "New Zealand", confidence: "high" },
  US: {
    timeZone: "America/New_York",
    zh: "美国（按美东时间估算）",
    en: "USA (Est. US East)",
    confidence: "medium",
  },
};

/**
 * 强地区指向的国别域名后缀（ccTLD）兜底映射；显式排除 `.com` / `.io` / `.co` / `.ai` / `.me` / `.tv` / `.gg` 等全球通用域名。
 */
const CCTLD_TIMEZONE_RULES: Array<{
  suffixes: string[];
  timeZone: string;
  regionLabelZh: string;
  regionLabelEn: string;
}> = [
  {
    suffixes: [".co.uk", ".org.uk", ".uk"],
    timeZone: "Europe/London",
    regionLabelZh: "英国（.uk 域名推断）",
    regionLabelEn: "UK (from domain)",
  },
  {
    suffixes: [".ie"],
    timeZone: "Europe/Dublin",
    regionLabelZh: "爱尔兰（.ie 域名推断）",
    regionLabelEn: "Ireland (from domain)",
  },
  {
    suffixes: [".de"],
    timeZone: "Europe/Berlin",
    regionLabelZh: "德国（.de 域名推断）",
    regionLabelEn: "Germany (from domain)",
  },
  {
    suffixes: [".fr"],
    timeZone: "Europe/Paris",
    regionLabelZh: "法国（.fr 域名推断）",
    regionLabelEn: "France (from domain)",
  },
  {
    suffixes: [".nl"],
    timeZone: "Europe/Amsterdam",
    regionLabelZh: "荷兰（.nl 域名推断）",
    regionLabelEn: "Netherlands (from domain)",
  },
  {
    suffixes: [".ch"],
    timeZone: "Europe/Zurich",
    regionLabelZh: "瑞士（.ch 域名推断）",
    regionLabelEn: "Switzerland (from domain)",
  },
  {
    suffixes: [".es"],
    timeZone: "Europe/Madrid",
    regionLabelZh: "西班牙（.es 域名推断）",
    regionLabelEn: "Spain (from domain)",
  },
  {
    suffixes: [".pt"],
    timeZone: "Europe/Lisbon",
    regionLabelZh: "葡萄牙（.pt 域名推断）",
    regionLabelEn: "Portugal (from domain)",
  },
  {
    suffixes: [".it"],
    timeZone: "Europe/Rome",
    regionLabelZh: "意大利（.it 域名推断）",
    regionLabelEn: "Italy (from domain)",
  },
  {
    suffixes: [".at"],
    timeZone: "Europe/Vienna",
    regionLabelZh: "奥地利（.at 域名推断）",
    regionLabelEn: "Austria (from domain)",
  },
  {
    suffixes: [".be"],
    timeZone: "Europe/Brussels",
    regionLabelZh: "比利时（.be 域名推断）",
    regionLabelEn: "Belgium (from domain)",
  },
  {
    suffixes: [".se"],
    timeZone: "Europe/Stockholm",
    regionLabelZh: "瑞典（.se 域名推断）",
    regionLabelEn: "Sweden (from domain)",
  },
  {
    suffixes: [".dk"],
    timeZone: "Europe/Copenhagen",
    regionLabelZh: "丹麦（.dk 域名推断）",
    regionLabelEn: "Denmark (from domain)",
  },
  {
    suffixes: [".no"],
    timeZone: "Europe/Oslo",
    regionLabelZh: "挪威（.no 域名推断）",
    regionLabelEn: "Norway (from domain)",
  },
  {
    suffixes: [".fi"],
    timeZone: "Europe/Helsinki",
    regionLabelZh: "芬兰（.fi 域名推断）",
    regionLabelEn: "Finland (from domain)",
  },
  {
    suffixes: [".pl"],
    timeZone: "Europe/Warsaw",
    regionLabelZh: "波兰（.pl 域名推断）",
    regionLabelEn: "Poland (from domain)",
  },
  {
    suffixes: [".cz"],
    timeZone: "Europe/Prague",
    regionLabelZh: "捷克（.cz 域名推断）",
    regionLabelEn: "Czechia (from domain)",
  },
  {
    suffixes: [".ua"],
    timeZone: "Europe/Kyiv",
    regionLabelZh: "乌克兰（.ua 域名推断）",
    regionLabelEn: "Ukraine (from domain)",
  },
  {
    suffixes: [".ca"],
    timeZone: "America/Toronto",
    regionLabelZh: "加拿大（.ca 域名推断）",
    regionLabelEn: "Canada (from domain)",
  },
  {
    suffixes: [".com.au", ".net.au", ".au"],
    timeZone: "Australia/Sydney",
    regionLabelZh: "澳大利亚（.au 域名推断）",
    regionLabelEn: "Australia (from domain)",
  },
  {
    suffixes: [".co.nz", ".nz"],
    timeZone: "Pacific/Auckland",
    regionLabelZh: "新西兰（.nz 域名推断）",
    regionLabelEn: "New Zealand (from domain)",
  },
  {
    suffixes: [".sg"],
    timeZone: "Asia/Singapore",
    regionLabelZh: "新加坡（.sg 域名推断）",
    regionLabelEn: "Singapore (from domain)",
  },
  {
    suffixes: [".jp", ".co.jp"],
    timeZone: "Asia/Tokyo",
    regionLabelZh: "日本（.jp 域名推断）",
    regionLabelEn: "Japan (from domain)",
  },
  {
    suffixes: [".kr", ".co.kr"],
    timeZone: "Asia/Seoul",
    regionLabelZh: "韩国（.kr 域名推断）",
    regionLabelEn: "South Korea (from domain)",
  },
  {
    suffixes: [".in", ".co.in"],
    timeZone: "Asia/Kolkata",
    regionLabelZh: "印度（.in 域名推断）",
    regionLabelEn: "India (from domain)",
  },
  {
    suffixes: [".hk"],
    timeZone: "Asia/Hong_Kong",
    regionLabelZh: "中国香港（.hk 域名推断）",
    regionLabelEn: "Hong Kong (from domain)",
  },
  {
    suffixes: [".tw"],
    timeZone: "Asia/Taipei",
    regionLabelZh: "中国台湾（.tw 域名推断）",
    regionLabelEn: "Taiwan (from domain)",
  },
  {
    suffixes: [".cn"],
    timeZone: "Asia/Shanghai",
    regionLabelZh: "中国内地（.cn 域名推断）",
    regionLabelEn: "China (from domain)",
  },
  {
    suffixes: [".ae"],
    timeZone: "Asia/Dubai",
    regionLabelZh: "阿联酋（.ae 域名推断）",
    regionLabelEn: "UAE (from domain)",
  },
  {
    suffixes: [".il", ".co.il"],
    timeZone: "Asia/Jerusalem",
    regionLabelZh: "以色列（.il 域名推断）",
    regionLabelEn: "Israel (from domain)",
  },
  {
    suffixes: [".br", ".com.br"],
    timeZone: "America/Sao_Paulo",
    regionLabelZh: "巴西（.br 域名推断）",
    regionLabelEn: "Brazil (from domain)",
  },
  {
    suffixes: [".mx"],
    timeZone: "America/Mexico_City",
    regionLabelZh: "墨西哥（.mx 域名推断）",
    regionLabelEn: "Mexico (from domain)",
  },
  {
    suffixes: [".za", ".co.za"],
    timeZone: "Africa/Johannesburg",
    regionLabelZh: "南非（.za 域名推断）",
    regionLabelEn: "South Africa (from domain)",
  },
];

export function isValidIanaTimeZone(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || (!trimmed.includes("/") && trimmed !== "UTC")) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsKeyword(normalizedText: string, keyword: string): boolean {
  if (/[^\x00-\x7F]/.test(keyword) && !/[a-z]/i.test(keyword)) {
    return normalizedText.includes(keyword);
  }
  const escaped = escapeRegExp(keyword.toLowerCase());
  const pattern = new RegExp(`(?:^|[^a-z])${escaped}(?:$|[^a-z])`, "i");
  return pattern.test(normalizedText);
}

function matchRuleList(normalizedText: string, rules: TimezoneRule[]): TimezoneRule | null {
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      if (containsKeyword(normalizedText, kw)) {
        return rule;
      }
    }
  }
  return null;
}

function matchTwoLetterCodeAfterComma(
  rawText: string,
  map: Record<
    string,
    { timeZone: string; zh: string; en: string; confidence?: TimezoneConfidence }
  >,
): { timeZone: string; zh: string; en: string; confidence: TimezoneConfidence } | null {
  // 严格匹配 `, XX` 大写字母（兼容后面跟空格、逗号或邮编），避免英文小写介词或德国 `DE` 误判
  const regex = /,\s*([A-Z]{2})(?=$|[\s,0-9])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    const code = match[1];
    const entry = map[code];
    if (entry) {
      return {
        timeZone: entry.timeZone,
        zh: entry.zh,
        en: entry.en,
        confidence: entry.confidence ?? "high",
      };
    }
  }
  return null;
}

function resolveFromLocationString(
  rawLocation: string,
  source: TimezoneResolutionSource,
  defaultConfidence: TimezoneConfidence,
): ResolvedTimezone | null {
  const trimmed = rawLocation.trim();
  if (!trimmed) return null;

  // 1. 允许用户直接输入标准 IANA 时区名（如 Europe/London）
  if (isValidIanaTimeZone(trimmed)) {
    return {
      timeZone: trimmed,
      regionLabelZh: trimmed,
      regionLabelEn: trimmed,
      source,
      confidence: defaultConfidence,
    };
  }

  const normalizedText = trimmed.toLowerCase().replace(/\s+/g, " ");

  // 2. 城市 / 都市圈精确匹配
  const cityMatch = matchRuleList(normalizedText, CITY_TIMEZONE_RULES);
  if (cityMatch) {
    return {
      timeZone: cityMatch.timeZone,
      regionLabelZh: cityMatch.regionLabelZh,
      regionLabelEn: cityMatch.regionLabelEn,
      source,
      confidence: defaultConfidence,
    };
  }

  // 3. 加拿大 / 美国州省全称
  const stateMatch = matchRuleList(normalizedText, STATE_PROVINCE_RULES);
  if (stateMatch) {
    return {
      timeZone: stateMatch.timeZone,
      regionLabelZh: stateMatch.regionLabelZh,
      regionLabelEn: stateMatch.regionLabelEn,
      source,
      confidence: defaultConfidence,
    };
  }

  // 4. 加拿大两位省代码（必须在 US 两位缩写前面，否则 `, ON, CA` 会先匹配 CA）
  const caMatch = matchTwoLetterCodeAfterComma(trimmed, CANADA_PROVINCE_ABBR_MAP);
  if (caMatch) {
    return {
      timeZone: caMatch.timeZone,
      regionLabelZh: caMatch.zh,
      regionLabelEn: caMatch.en,
      source,
      confidence: defaultConfidence,
    };
  }

  // 5. 若显式提及 Canada 且后面写了 ", CA"，按加拿大处理而非加州
  const mentionsCanada = containsKeyword(normalizedText, "canada") || trimmed.includes("加拿大");
  if (!mentionsCanada) {
    const usMatch = matchTwoLetterCodeAfterComma(trimmed, US_STATE_ABBR_MAP);
    if (usMatch) {
      return {
        timeZone: usMatch.timeZone,
        regionLabelZh: usMatch.zh,
        regionLabelEn: usMatch.en,
        source,
        confidence: defaultConfidence,
      };
    }
  }

  // 6. 逗号后的两位国家 ISO 码（如 `Stuttgart, DE`）
  const isoMatch = matchTwoLetterCodeAfterComma(trimmed, COUNTRY_ISO_ABBR_MAP);
  if (isoMatch) {
    return {
      timeZone: isoMatch.timeZone,
      regionLabelZh: isoMatch.zh,
      regionLabelEn: isoMatch.en,
      source,
      confidence: source === "website_text" ? "low" : isoMatch.confidence,
    };
  }

  // 7. 国家名称兜底
  for (const rule of COUNTRY_RULES) {
    for (const kw of rule.keywords) {
      if (containsKeyword(normalizedText, kw)) {
        return {
          timeZone: rule.timeZone,
          regionLabelZh: rule.regionLabelZh,
          regionLabelEn: rule.regionLabelEn,
          source,
          confidence: source === "website_text" ? "low" : rule.confidence,
        };
      }
    }
  }

  return null;
}

/**
 * 从机构官网公开文案中提取“所在地”短语（如 `based in Amsterdam`、`studio in Berlin`），供线索评估自动补全 `location`。
 */
export function extractLocationHintFromWebsiteText(websiteSummary?: string | null): string | null {
  if (!websiteSummary) return null;
  const snippet = websiteSummary.slice(0, 4000);

  const patterns = [
    /\b(?:based|headquartered|located|founded|studio|agency|team|offices?)\s+in\s+([A-Z][A-Za-zÀ-ÿ.'-]*(?:\s+[A-Z][A-Za-zÀ-ÿ.'-]*){0,2}(?:,\s*[A-Z][A-Za-zÀ-ÿ]{1,20})?)/g,
    /\boffices?\s+in\s+([A-Z][A-Za-zÀ-ÿ.'-]*(?:\s+[A-Z][A-Za-zÀ-ÿ.'-]*){0,2})/g,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(snippet)) !== null) {
      const candidate = match[1]?.trim().replace(/[.,;:]$/, "");
      if (!candidate || candidate.length < 2) continue;
      if (resolveFromLocationString(candidate, "website_text", "low")) {
        return candidate.slice(0, 160);
      }
    }
  }

  return null;
}

/**
 * 按「人工/导入地区 > 国别域名后缀 > 官网正文地点」三级优先级推断公司所在 IANA 时区。
 */
export function resolveCompanyTimezone({
  location,
  normalizedDomain,
  websiteSummary,
}: {
  location?: string | null;
  normalizedDomain?: string | null;
  websiteSummary?: string | null;
}): ResolvedTimezone | null {
  if (location?.trim()) {
    const byLocation = resolveFromLocationString(location, "location", "high");
    if (byLocation) return byLocation;
  }

  if (normalizedDomain?.trim()) {
    const cleanDomain = normalizedDomain
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");
    for (const rule of CCTLD_TIMEZONE_RULES) {
      if (rule.suffixes.some((suffix) => cleanDomain.endsWith(suffix))) {
        return {
          timeZone: rule.timeZone,
          regionLabelZh: rule.regionLabelZh,
          regionLabelEn: rule.regionLabelEn,
          source: "domain_tld",
          confidence: "medium",
        };
      }
    }
  }

  if (websiteSummary?.trim()) {
    const extracted = extractLocationHintFromWebsiteText(websiteSummary);
    if (extracted) {
      const byWebsite = resolveFromLocationString(extracted, "website_text", "low");
      if (byWebsite) return byWebsite;
    }
  }

  return null;
}

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayIndex: number; // 0 = Sun ... 6 = Sat
};

const WEEKDAY_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const WEEKDAY_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const MONTH_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const WEEKDAY_NAME_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = part.value;
    }
  }

  const rawHour = Number.parseInt(map.hour ?? "0", 10);
  return {
    year: Number.parseInt(map.year ?? "1970", 10),
    month: Number.parseInt(map.month ?? "1", 10),
    day: Number.parseInt(map.day ?? "1", 10),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number.parseInt(map.minute ?? "0", 10),
    second: Number.parseInt(map.second ?? "0", 10),
    weekdayIndex: WEEKDAY_NAME_TO_INDEX[map.weekday ?? "Sun"] ?? 0,
  };
}

/** 计算给定时刻在目标时区相对 UTC 的偏移分钟数（例如东八区 `+480`，印度 `+330`，纽约冬令时 `-300`）。 */
export function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
  const parts = getZonedParts(date, timeZone);
  const zonedUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const truncatedNowMs = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((zonedUtcMs - truncatedNowMs) / 60_000);
}

/**
 * 将目标时区的墙上时间（年/月/日 时:分）精确换算为 UTC `Date`（两步收敛处理夏令时切换跳变）。
 */
export function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const wallUtcGuessMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset1 = getTimeZoneOffsetMinutes(new Date(wallUtcGuessMs), timeZone);
  const firstCandidateMs = wallUtcGuessMs - offset1 * 60_000;
  const offset2 = getTimeZoneOffsetMinutes(new Date(firstCandidateMs), timeZone);
  return new Date(wallUtcGuessMs - offset2 * 60_000);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUtcOffsetLabel(offsetMinutes: number): string {
  if (offsetMinutes === 0) return "UTC+0";
  const sign = offsetMinutes > 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${pad2(mins)}`;
}

function formatOffsetDiffLabel(diffMinutes: number, isZh: boolean): string {
  if (diffMinutes === 0) {
    return isZh ? "与你同时区" : "Same timezone";
  }
  const abs = Math.abs(diffMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  const durationZh =
    mins === 0 ? `${hours} 小时` : hours === 0 ? `${mins} 分钟` : `${hours} 小时 ${mins} 分钟`;
  const durationEn = mins === 0 ? `${hours}h` : hours === 0 ? `${mins}m` : `${hours}h ${mins}m`;

  if (diffMinutes > 0) {
    return isZh ? `比你快 ${durationZh}` : `${durationEn} ahead`;
  }
  return isZh ? `比你慢 ${durationZh}` : `${durationEn} behind`;
}

function addCalendarDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function formatRelativeDayPrefix(
  targetParts: ZonedParts,
  refParts: ZonedParts,
  isZh: boolean,
): string {
  const targetDayNum =
    Date.UTC(targetParts.year, targetParts.month - 1, targetParts.day) / 86_400_000;
  const refDayNum = Date.UTC(refParts.year, refParts.month - 1, refParts.day) / 86_400_000;
  const diffDays = Math.round(targetDayNum - refDayNum);

  if (diffDays === 0) return isZh ? "今天" : "Today";
  if (diffDays === 1) return isZh ? "明天" : "Tomorrow";

  return isZh
    ? `${targetParts.month}/${targetParts.day} ${WEEKDAY_ZH[targetParts.weekdayIndex]}`
    : `${WEEKDAY_EN[targetParts.weekdayIndex]}, ${MONTH_EN[targetParts.month - 1]} ${targetParts.day}`;
}

type PrimeWindowSpec = {
  startMinutes: number;
  endMinutes: number;
};

/** 某星期在工作日对应的建议预约窗口（按收件方当地时间分钟数表示）。 */
function getPrimeWindowForWeekday(weekdayIndex: number): PrimeWindowSpec | null {
  // 周一避开早间收件箱清理高峰，选 10:00–11:30
  if (weekdayIndex === 1) {
    return { startMinutes: 10 * 60, endMinutes: 11 * 60 + 30 };
  }
  // 周二至周四黄金时段：09:30–11:00
  if (weekdayIndex >= 2 && weekdayIndex <= 4) {
    return { startMinutes: 9 * 60 + 30, endMinutes: 11 * 60 };
  }
  // 周五选 09:00–10:30，避开周五下午低回复率
  if (weekdayIndex === 5) {
    return { startMinutes: 9 * 60, endMinutes: 10 * 60 + 30 };
  }
  return null;
}

function classifyCurrentWindow(weekdayIndex: number, minuteOfDay: number): SendWindowStatus {
  // 周六/周日
  if (weekdayIndex === 0 || weekdayIndex === 6) {
    return "wait";
  }
  // 周一
  if (weekdayIndex === 1) {
    if (minuteOfDay >= 10 * 60 && minuteOfDay < 11 * 60 + 30) return "optimal";
    if (
      (minuteOfDay >= 9 * 60 && minuteOfDay < 10 * 60) ||
      (minuteOfDay >= 13 * 60 + 30 && minuteOfDay < 16 * 60)
    ) {
      return "good";
    }
    return "wait";
  }
  // 周二～周四
  if (weekdayIndex >= 2 && weekdayIndex <= 4) {
    if (minuteOfDay >= 9 * 60 && minuteOfDay < 11 * 60 + 30) return "optimal";
    if (minuteOfDay >= 13 * 60 + 30 && minuteOfDay < 16 * 60) return "good";
    return "wait";
  }
  // 周五
  if (minuteOfDay >= 9 * 60 && minuteOfDay < 11 * 60) return "optimal";
  if (minuteOfDay >= 11 * 60 && minuteOfDay < 12 * 60) return "good";
  return "wait";
}

function findNextPrimeWindow(
  now: Date,
  recipientNowParts: ZonedParts,
  recipientTz: string,
): { startUtc: Date; endUtc: Date } {
  const currentMinute = recipientNowParts.hour * 60 + recipientNowParts.minute;

  for (let dayOffset = 0; dayOffset <= 7; dayOffset += 1) {
    const cal = addCalendarDays(
      recipientNowParts.year,
      recipientNowParts.month,
      recipientNowParts.day,
      dayOffset,
    );
    const weekdayIndex = (recipientNowParts.weekdayIndex + dayOffset) % 7;
    const spec = getPrimeWindowForWeekday(weekdayIndex);
    if (!spec) continue;

    // 若今天仍处于黄金窗口结束前至少 20 分钟，或者还没到今天窗口，则按规则选择
    const startHour = Math.floor(spec.startMinutes / 60);
    const startMinute = spec.startMinutes % 60;
    const endHour = Math.floor(spec.endMinutes / 60);
    const endMinute = spec.endMinutes % 60;

    if (dayOffset === 0) {
      // 如果还没到达今天建议开始时间，直接使用今天窗口
      if (currentMinute < spec.startMinutes) {
        const startUtc = zonedWallTimeToUtc(
          cal.year,
          cal.month,
          cal.day,
          startHour,
          startMinute,
          recipientTz,
        );
        const endUtc = zonedWallTimeToUtc(
          cal.year,
          cal.month,
          cal.day,
          endHour,
          endMinute,
          recipientTz,
        );
        if (startUtc.getTime() >= now.getTime() - 60_000) {
          return { startUtc, endUtc };
        }
      }
      // 已经进入或过了今天上午黄金窗口，预约下一个工作日窗口
      continue;
    }

    const startUtc = zonedWallTimeToUtc(
      cal.year,
      cal.month,
      cal.day,
      startHour,
      startMinute,
      recipientTz,
    );
    const endUtc = zonedWallTimeToUtc(
      cal.year,
      cal.month,
      cal.day,
      endHour,
      endMinute,
      recipientTz,
    );
    return { startUtc, endUtc };
  }

  // 理论上 7 天内必然命中工作日，此处仅作类型兜底
  const fallbackStart = new Date(now.getTime() + 24 * 3600_000);
  return { startUtc: fallbackStart, endUtc: new Date(fallbackStart.getTime() + 90 * 60_000) };
}

function buildLocalizedHeadlineAndReason({
  status,
  weekdayIndex,
  minuteOfDay,
  isZh,
  recommendedUserLabel,
  recommendedRecipientLabel,
}: {
  status: SendWindowStatus;
  weekdayIndex: number;
  minuteOfDay: number;
  isZh: boolean;
  recommendedUserLabel: string;
  recommendedRecipientLabel: string;
}): { headline: string; reason: string } {
  const isWeekend = weekdayIndex === 0 || weekdayIndex === 6;

  if (status === "optimal") {
    return isZh
      ? {
          headline: "当前正处于对方黄金工作时段，建议立刻发送",
          reason:
            weekdayIndex >= 2 && weekdayIndex <= 4
              ? "周二至周四上午 09:00–11:30 是设计机构决策者打开率与回复率最高的时段。"
              : weekdayIndex === 1
                ? "周一 10:00–11:30 已避开早间收件箱清理高峰，适合马上联系。"
                : "周五上午 09:00–11:00 对方仍在处理本周工作邮件，建议尽早发出。",
        }
      : {
          headline: "Prime inbox hours right now — best time to send",
          reason:
            weekdayIndex >= 2 && weekdayIndex <= 4
              ? "Tue–Thu 09:00–11:30 local delivers the highest open and reply rates for agency founders."
              : weekdayIndex === 1
                ? "Monday 10:00–11:30 avoids the early-morning inbox triage rush."
                : "Friday morning before 11:00 catches founders before weekend wrap-up.",
        };
  }

  if (status === "good") {
    return isZh
      ? {
          headline: "对方当前处于常规办公时段，现在可发送",
          reason:
            weekdayIndex === 1 && minuteOfDay < 10 * 60
              ? `周一刚上班时收件箱较拥挤；现在可发，或稍等至 ${recommendedUserLabel}（对方 ${recommendedRecipientLabel}）更佳。`
              : weekdayIndex === 5
                ? `周五临近午休回复率略降；现在可发，也可预约到 ${recommendedUserLabel}。`
                : `下午 13:30–16:00 处于可触达工作时段；若追求最高回复率，可预约至 ${recommendedUserLabel}。`,
        }
      : {
          headline: "Active business hours — good to send now",
          reason:
            weekdayIndex === 1 && minuteOfDay < 10 * 60
              ? `Early Monday inboxes are crowded; fine to send now or wait for ${recommendedUserLabel}.`
              : `Afternoon hours are reachable; for peak reply rates, schedule for ${recommendedUserLabel} (${recommendedRecipientLabel} local).`,
        };
  }

  // status === "wait"
  if (isWeekend) {
    return isZh
      ? {
          headline: `对方处于周末休息，建议预约在 ${recommendedUserLabel} 发送`,
          reason: `对应对方当地时间 ${recommendedRecipientLabel}（周末发信易沉底，周一 10:00 后及周二～周四上午回复率更高）。`,
        }
      : {
          headline: `Weekend locally — schedule for ${recommendedUserLabel}`,
          reason: `Matches ${recommendedRecipientLabel} local time so your pitch lands fresh at the top of the Monday inbox.`,
        };
  }

  if (weekdayIndex === 5 && minuteOfDay >= 12 * 60) {
    return isZh
      ? {
          headline: `对方已是周五下午/傍晚，建议下周 ${recommendedUserLabel} 发送`,
          reason: `周五午后冷邮件极易被周末积压淹没，预约在对方 ${recommendedRecipientLabel} 触达效果最好。`,
        }
      : {
          headline: `Friday afternoon locally — schedule for ${recommendedUserLabel}`,
          reason: `Friday afternoon cold emails get buried over the weekend; aim for ${recommendedRecipientLabel} local.`,
        };
  }

  return isZh
    ? {
        headline: `对方目前非黄金收件时段，建议 ${recommendedUserLabel} 发送`,
        reason: `对应对方当地时间 ${recommendedRecipientLabel}，刚进入上午查收邮箱的工作节拍，打开率最高。`,
      }
    : {
        headline: `Outside prime hours — best at ${recommendedUserLabel}`,
        reason: `Lands at ${recommendedRecipientLabel} local time when agency leads check morning email.`,
      };
}

/**
 * 计算目标公司的当前当地时间、时差与针对当前时刻的邮件发送时间建议。
 * 无法推断时区时返回 `null`。
 */
export function getSendTimeRecommendation({
  location,
  normalizedDomain,
  websiteSummary,
  now = new Date(),
  userTimeZone = "Asia/Shanghai",
  locale = "zh",
}: {
  location?: string | null;
  normalizedDomain?: string | null;
  websiteSummary?: string | null;
  now?: Date;
  userTimeZone?: string;
  locale?: "zh" | "en";
}): SendTimeRecommendation | null {
  const resolved = resolveCompanyTimezone({
    location,
    normalizedDomain,
    websiteSummary,
  });
  if (!resolved) return null;

  const effectiveUserTz = isValidIanaTimeZone(userTimeZone) ? userTimeZone : "Asia/Shanghai";
  const isZh = locale === "zh";

  const recipientNow = getZonedParts(now, resolved.timeZone);
  const userNow = getZonedParts(now, effectiveUserTz);

  const recipientOffsetMinutes = getTimeZoneOffsetMinutes(now, resolved.timeZone);
  const userOffsetMinutes = getTimeZoneOffsetMinutes(now, effectiveUserTz);
  const offsetDiffMinutes = recipientOffsetMinutes - userOffsetMinutes;

  const recipientClockTime = `${pad2(recipientNow.hour)}:${pad2(recipientNow.minute)}`;
  const recipientTimeFormatted = isZh
    ? `${WEEKDAY_ZH[recipientNow.weekdayIndex]} ${recipientClockTime}`
    : `${WEEKDAY_EN[recipientNow.weekdayIndex]} ${recipientClockTime}`;

  const minuteOfDay = recipientNow.hour * 60 + recipientNow.minute;
  const status = classifyCurrentWindow(recipientNow.weekdayIndex, minuteOfDay);

  const { startUtc: nextStartUtc, endUtc: nextEndUtc } = findNextPrimeWindow(
    now,
    recipientNow,
    resolved.timeZone,
  );

  // 如果当前正好处于黄金窗口内，建议窗口展示今日剩余/当前黄金时段，定时基准即为 now
  let displayWindowStartUtc = nextStartUtc;
  let displayWindowEndUtc = nextEndUtc;
  let minutesUntilOptimal = Math.max(
    0,
    Math.round((nextStartUtc.getTime() - now.getTime()) / 60_000),
  );

  if (status === "optimal") {
    minutesUntilOptimal = 0;
    const spec = getPrimeWindowForWeekday(recipientNow.weekdayIndex) ?? {
      startMinutes: 9 * 60 + 30,
      endMinutes: 11 * 60,
    };
    displayWindowStartUtc = zonedWallTimeToUtc(
      recipientNow.year,
      recipientNow.month,
      recipientNow.day,
      Math.floor(spec.startMinutes / 60),
      spec.startMinutes % 60,
      resolved.timeZone,
    );
    displayWindowEndUtc = zonedWallTimeToUtc(
      recipientNow.year,
      recipientNow.month,
      recipientNow.day,
      Math.floor(spec.endMinutes / 60),
      spec.endMinutes % 60,
      resolved.timeZone,
    );
  }

  const winStartRecipient = getZonedParts(displayWindowStartUtc, resolved.timeZone);
  const winEndRecipient = getZonedParts(displayWindowEndUtc, resolved.timeZone);
  const winStartUser = getZonedParts(displayWindowStartUtc, effectiveUserTz);
  const winEndUser = getZonedParts(displayWindowEndUtc, effectiveUserTz);

  const recipientDayPrefix = formatRelativeDayPrefix(winStartRecipient, recipientNow, isZh);
  const userDayPrefix = formatRelativeDayPrefix(winStartUser, userNow, isZh);

  const recipientStartClock = `${pad2(winStartRecipient.hour)}:${pad2(winStartRecipient.minute)}`;
  const recipientEndClock = `${pad2(winEndRecipient.hour)}:${pad2(winEndRecipient.minute)}`;
  const userStartClock = `${pad2(winStartUser.hour)}:${pad2(winStartUser.minute)}`;
  const userEndClock = `${pad2(winEndUser.hour)}:${pad2(winEndUser.minute)}`;

  const recommendedWindowRecipient = `${recipientDayPrefix} ${recipientStartClock}–${recipientEndClock}`;
  const recommendedWindowUser = `${userDayPrefix} ${userStartClock}–${userEndClock}`;

  const scheduleParts = status === "optimal" ? userNow : winStartUser;
  const foxmailScheduleAt = `${scheduleParts.year}-${pad2(scheduleParts.month)}-${pad2(scheduleParts.day)} ${pad2(scheduleParts.hour)}:${pad2(scheduleParts.minute)}`;

  const foxmailScheduleTip =
    status === "optimal"
      ? isZh
        ? "当前即为黄金时段，打开 Foxmail 可直接发送"
        : "Prime window active now — send immediately in Foxmail"
      : isZh
        ? `可在 Foxmail 点击「定时发送」设为 ${foxmailScheduleAt}`
        : `Set Foxmail Scheduled Send to ${foxmailScheduleAt}`;

  const { headline, reason } = buildLocalizedHeadlineAndReason({
    status,
    weekdayIndex: recipientNow.weekdayIndex,
    minuteOfDay,
    isZh,
    recommendedUserLabel: recommendedWindowUser,
    recommendedRecipientLabel: recommendedWindowRecipient,
  });

  return {
    resolved,
    status,
    recipientClockTime,
    recipientTimeFormatted,
    recipientUtcOffsetLabel: formatUtcOffsetLabel(recipientOffsetMinutes),
    offsetDiffMinutes,
    offsetDiffLabel: formatOffsetDiffLabel(offsetDiffMinutes, isZh),
    headline,
    reason,
    recommendedWindowRecipient,
    recommendedWindowUser,
    foxmailScheduleAt,
    foxmailScheduleTip,
    nextWindowStartUtcIso: (status === "optimal" ? now : nextStartUtc).toISOString(),
    minutesUntilOptimal,
    isWeekdayPrimeDay: recipientNow.weekdayIndex >= 2 && recipientNow.weekdayIndex <= 4,
  };
}
