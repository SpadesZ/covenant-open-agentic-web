// Coded tools for Westbrook Libraries (example). Data, terms and the steward travel together and run in the caller's sandbox.
const TERMS = {"publisher":"Westbrook Libraries (example)","dataset":"loans-2026h1","version":"2026.06-example","rowId":"loan_id","licence":"Synthetic example. Aggregates only; never attempt to identify a member.","columns":{"loan_id":{"role":"identifier"},"member_id":{"role":"identifier"},"branch":{"role":"dimension"},"month":{"role":"dimension"},"age_group":{"role":"quasi-identifier"},"items":{"role":"measure","unit":"items"},"late":{"role":"measure","unit":"late returns"}},"rules":{"aggregateOnly":true,"minGroupSize":10,"minSensitiveCount":{"late":3},"maxGroupColumns":2,"groupable":["branch","month","age_group"],"measurable":["items","late"]},"obligations":{"attribution":"Loan figures: Westbrook Libraries (synthetic example)."}};
function decode(columns) {
  const names = Object.keys(columns);
  const length = (columns[names[0]].values ?? columns[names[0]].codes).length;
  const rows = new Array(length);
  for (let i = 0; i < length; i++) {
    const row = {};
    for (const name of names) { const column = columns[name]; row[name] = column.values ? column.values[i] : column.dict[column.codes[i]]; }
    rows[i] = row;
  }
  return rows;
}
const ROWS = decode({"loan_id":{"values":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192,193,194,195,196,197,198,199,200,201,202,203,204,205,206,207,208,209,210,211,212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,243,244,245,246,247,248,249,250,251,252,253,254,255,256,257,258,259,260,261,262,263,264,265,266,267,268,269,270,271,272,273,274,275,276,277,278,279,280,281,282,283,284,285,286,287,288,289,290,291,292,293,294,295,296,297,298,299,300,301,302,303,304,305,306,307,308,309,310,311,312,313,314,315,316,317,318,319,320,321,322,323,324,325,326,327,328,329,330,331,332,333,334,335,336,337,338,339,340,341,342,343,344,345,346,347,348,349,350,351,352,353,354,355,356,357,358,359,360,361,362,363,364,365,366,367,368,369,370,371,372,373,374,375,376,377,378,379,380,381,382,383,384,385,386,387,388,389,390,391,392,393,394,395,396,397,398,399,400,401,402,403,404,405,406,407,408,409,410,411,412,413,414,415,416,417,418]},"member_id":{"dict":["M1066","M1195","M1068","M1204","M1316","M1031","M1193","M1285","M1166","M1261","M1205","M1281","M1254","M1120","M1002","M1298","M1307","M1252","M1310","M1183","M1215","M1179","M1013","M1364","M1335","M1053","M1072","M1063","M1346","M1384","M1137","M1353","M1024","M1059","M1151","M1094","M1029","M1055","M1021","M1115","M1286","M1004","M1075","M1229","M1116","M1129","M1177","M1376","M1049","M1340","M1124","M1350","M1196","M1102","M1085","M1241","M1131","M1309","M1227","M1157","M1324","M1113","M1268","M1311","M1078","M1345","M1191","M1270","M1250","M1070","M1104","M1069","M1305","M1206","M1377","M1371","M1001","M1386","M1262","M1360","M1278","M1383","M1234","M1382","M1154","M1025","M1091","M1026","M1221","M1100","M1347","M1071","M1370","M1173","M1388","M1312","M1122","M1016","M1128","M1077","M1158","M1017","M1015","M1093","M1372","M1379","M1076","M1303","M1336","M1150","M1257","M1155","M1313","M1199","M1114","M1276","M1190","M1214","M1211","M1022","M1378","M1344","M1381","M1219","M1244","M1271","M1140","M1171","M1265","M1337","M1167","M1092","M1041","M1082","M1012","M1248","M1389","M1182","M1329","M1267","M1079","M1189","M1185","M1186","M1306","M1188","M1282","M1038","M1209","M1008","M1302","M1118","M1304","M1161","M1210","M1358","M1057","M1232","M1018","M1237","M1111","M1363","M1045","M1203","M1052","M1367","M1032","M1333","M1000","M1247","M1332","M1290","M1187","M1258","M1348","M1201","M1011","M1047","M1273","M1028","M1181","M1081","M1132","M1143","M1220","M1263","M1321","M1065","M1354","M1160","M1054","M1067","M1086","M1127","M1109","M1361","M1289","M1352","M1223","M1106","M1368","M1322","M1399","M1235","M1112","M1153","M1394","M1108","M1249","M1334","M1288","M1030","M1226","M1095","M1272","M1341","M1385","M1393","M1169","M1398","M1387","M1317","M1046","M1296","M1126","M1062","M1147","M1287","M1266","M1299","M1319","M1260","M1239","M1197","M1253","M1146","M1083","M1291","M1019","M1208","M1142","M1338","M1326","M1314","M1373","M1202","M1119","M1107","M1138","M1230","M1103","M1362","M1105","M1117","M1294","M1048","M1240","M1162","M1392","M1330","M1301","M1149","M1231","M1035"],"codes":[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,15,30,31,32,33,34,35,36,37,28,38,39,40,41,42,43,44,45,46,47,48,19,49,50,51,52,53,54,55,53,56,57,58,59,41,60,61,62,63,9,62,64,65,0,51,66,67,68,46,69,70,71,72,73,7,74,75,76,77,78,79,80,81,28,82,83,84,85,86,87,88,89,90,27,84,91,20,92,93,94,17,95,96,97,98,99,40,100,9,75,18,101,102,103,104,105,106,107,79,73,108,109,110,86,111,112,113,114,115,116,117,118,119,120,121,93,122,94,123,124,125,104,126,127,128,129,129,130,131,132,133,80,134,135,136,137,138,4,90,139,140,141,142,91,143,144,104,49,143,145,146,147,148,149,150,151,152,153,86,154,155,156,33,157,158,159,61,160,26,161,162,163,142,164,165,166,112,167,168,169,170,171,103,172,120,24,32,173,174,175,176,177,45,178,160,179,180,181,182,183,0,184,99,185,125,186,187,122,188,178,189,190,84,191,135,115,40,143,192,116,106,193,194,195,45,196,76,197,152,198,199,200,151,19,176,152,201,202,203,194,204,205,139,206,207,208,209,186,136,15,118,170,55,210,44,64,211,12,27,212,213,141,160,214,215,198,48,216,183,217,218,189,17,202,52,91,219,158,220,221,222,223,224,213,225,226,227,205,55,207,81,223,120,228,229,230,231,232,233,35,234,235,130,99,236,60,99,237,205,238,200,29,155,38,74,235,239,240,241,86,242,190,69,92,11,243,128,244,125,242,18,245,234,246,63,111,145,247,53,248,147,249,64,110,186,192,116,125,229,204,250,237,98,54,251,252,230,253,231,254,89,23,255,41,256,257,150,128,258,131,61,259,250,233,260,261,54,190,46,204,262,123,261,249,263,122,218,120]},"branch":{"dict":["Central","Riverside","Hillcrest","Old Town"],"codes":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3]},"month":{"values":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,6,6,6,6,6,6,6,6,6,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4,4,4,5,5,5,5,5,5,5,5,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,6,6,6,6,6,6,6,6,6,6]},"age_group":{"dict":["child","adult","senior","teen"],"codes":[0,1,1,2,3,3,0,1,1,1,1,0,1,3,0,2,0,0,1,3,0,3,3,1,2,3,2,3,0,2,3,1,1,3,1,1,3,1,3,2,1,3,0,1,0,3,0,1,0,3,1,2,0,3,1,3,1,0,3,1,1,0,2,0,0,3,1,1,0,2,2,3,3,1,1,3,3,3,1,0,0,1,2,2,1,0,1,2,1,2,0,1,1,2,2,1,3,1,3,1,2,3,3,1,3,1,0,2,0,0,3,0,3,1,1,2,1,2,2,0,2,1,0,2,0,1,0,1,1,2,0,1,1,1,2,2,0,1,1,0,1,0,1,2,1,2,1,3,2,1,0,2,1,2,2,3,1,1,0,0,1,0,3,2,1,3,3,1,2,0,0,1,1,1,3,0,2,3,1,1,0,3,1,2,0,1,1,2,3,2,3,0,3,0,0,0,2,2,1,2,0,3,0,0,2,0,1,3,1,3,2,1,0,3,1,2,0,2,3,1,1,3,0,1,2,1,2,2,1,1,2,2,2,0,3,2,3,0,1,1,2,2,1,1,1,2,0,0,2,3,3,3,1,2,1,3,2,2,1,0,3,2,3,3,3,1,3,1,3,3,0,3,0,1,3,2,3,1,2,3,0,3,1,0,1,2,2,3,2,0,0,2,2,1,2,3,2,2,0,1,2,1,0,1,2,1,1,2,0,1,3,3,1,2,0,3,0,0,1,2,0,1,2,1,1,2,3,2,1,2,2,3,2,2,0,0,0,1,0,3,1,0,1,2,0,1,1,3,0,2,3,2,0,3,3,0,1,0,3,2,1,1,1,1,0,3,3,0,1,2,0,0,2,2,3,2,2,1,1,1,2,2,0,3,2,2,0,1,2,0,2,2,2,1,0,1,1,2,1,3,3,1,3,0,1,0,1,3,1,0,1,0,3,2,2,1,0,0]},"items":{"values":[2,3,5,1,4,5,4,1,5,5,5,1,3,5,2,2,4,2,2,3,2,4,4,3,1,2,3,3,5,3,4,4,2,5,2,1,3,3,1,2,4,2,3,4,3,4,2,5,1,1,5,4,4,1,5,3,2,4,2,3,5,3,5,1,4,1,3,4,1,2,4,2,1,5,3,4,4,3,1,2,1,1,3,4,1,3,5,2,3,2,3,5,2,5,1,3,2,5,1,3,5,4,3,2,5,5,5,1,4,2,1,5,3,2,3,2,2,5,5,5,2,4,5,3,3,5,3,2,1,5,1,4,4,1,5,5,5,2,1,4,5,1,5,5,4,3,5,2,1,1,4,2,1,4,1,5,4,1,2,5,1,3,3,1,3,2,5,1,5,2,4,4,1,4,1,2,2,2,3,3,2,3,5,3,5,3,3,5,5,5,1,3,3,2,4,5,4,5,5,3,4,3,1,2,4,2,3,1,5,5,4,2,5,5,5,4,3,1,2,3,5,1,4,3,4,5,4,4,2,2,1,1,2,2,2,1,4,1,2,1,4,4,3,1,1,2,5,2,5,5,4,3,3,5,1,4,1,2,5,1,2,4,5,1,1,3,2,2,2,3,1,2,4,2,5,4,5,1,5,3,5,1,1,2,4,3,3,2,4,4,4,1,3,2,2,2,5,3,5,1,2,1,3,3,1,4,5,2,3,1,1,3,1,5,3,4,4,4,2,3,1,5,1,4,2,4,1,3,4,5,5,4,2,2,3,1,5,3,2,5,4,3,5,1,3,3,2,1,5,3,4,2,4,1,3,5,3,4,3,3,2,2,1,4,1,2,4,2,3,5,2,4,4,2,3,5,5,1,3,5,5,2,4,3,4,4,2,2,2,4,5,5,4,5,4,2,3,4,4,5,2,3,5,4,3,5,2,5,1,2,3,4,4,5,5,3,4,3]},"late":{"values":[0,1,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,1,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,1,0,0,1,0,0,0,0,0,0,1,0,0,0,1,0,1,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,0,0,0,1,0,1,1,0,0,0,0,0,0,0,0,0,1,0,0,0,0,1,0,1,0,0,1,0,0,0,1,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,1,1,0,0,1,0,0,0,0,1,0,0,0,0,1,0,1,0,0,1,1,0,0,0,1,1,0,0,1,0,0,0,0,1,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,1,1,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0]}});
// Data steward: answers aggregate questions over one publisher's rows under that publisher's terms.
// Self-contained on purpose (no imports): it is inlined into the coded-tool bundle that runs in the caller's sandbox.

const FNS = ['count', 'sum', 'avg', 'min', 'max'];
const OPS = ['=', '!=', '<', '<=', '>', '>=', 'in'];
const MAX_IN = 100;

// SHA-256, written out because the bundle runs with no imports and no Web Crypto (which is async anyway). A row
// fingerprint is the SHA-256 of the sorted row IDs: a cryptographic commitment to exactly which rows were counted.
const SHA_K = [];
const SHA_H = [];
for (let n = 2, found = 0; found < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
  if (!prime) continue;
  if (found < 8) SHA_H[found] = (n ** (1 / 2) % 1) * 2 ** 32 | 0;
  SHA_K[found++] = (n ** (1 / 3) % 1) * 2 ** 32 | 0;
}

function sha256(text) {
  const bytes = Array.from(unescape(encodeURIComponent(text)), ch => ch.charCodeAt(0)); // UTF-8 without TextEncoder
  const bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (bits >>> (i * 8)) & 0xff);
  const h = SHA_H.slice();
  const w = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < bytes.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = (bytes[at + 4 * i] << 24) | (bytes[at + 4 * i + 1] << 16) | (bytes[at + 4 * i + 2] << 8) | bytes[at + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [k, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
    }
    [a, b, c, d, e, f, g, k].forEach((value, i) => { h[i] = (h[i] + value) | 0; });
  }
  return h.map(value => (value >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Check a query plan against the terms. Returns a list of plain-language violations (empty when allowed). */
function checkTerms(plan, terms) {
  const problems = [];
  const columns = terms.columns;
  const groupBy = plan.groupBy ?? [];
  const measures = plan.measures ?? [];
  const filters = plan.filters ?? [];
  if (!Array.isArray(groupBy) || !Array.isArray(measures) || !Array.isArray(filters)) return ['groupBy, measures and filters must be lists.'];
  if (terms.rules.aggregateOnly && !measures.length) problems.push('This publisher only releases aggregates. Ask for a count, sum or average.');
  for (const column of groupBy) {
    if (!columns[column]) problems.push(`Unknown column "${column}".`);
    else if (!terms.rules.groupable.includes(column)) problems.push(`"${column}" cannot be used for grouping (${columns[column].role}).`);
  }
  if (groupBy.length > terms.rules.maxGroupColumns) problems.push(`Group by at most ${terms.rules.maxGroupColumns} columns.`);
  for (const measure of measures) {
    if (!FNS.includes(measure.fn)) problems.push(`Unsupported function "${measure.fn}".`);
    if (measure.fn !== 'count' && !terms.rules.measurable.includes(measure.column)) problems.push(`"${measure.column}" is not a released measure.`);
  }
  for (const filter of filters) {
    if (!OPS.includes(filter.op)) problems.push(`Unsupported operator "${filter.op}".`);
    // Each row is compared with every listed value: a long list would tie up whoever runs the plan.
    if (filter.op === 'in' && (Array.isArray(filter.value) ? filter.value : String(filter.value).split(',')).length > MAX_IN) problems.push(`An "in" filter takes at most ${MAX_IN} values.`);
    if (!columns[filter.column]) problems.push(`Unknown column "${filter.column}".`);
    else if (columns[filter.column].role === 'identifier' || columns[filter.column].role === 'quasi-identifier') problems.push(`"${filter.column}" cannot be filtered on; it could single out people.`);
  }
  return problems;
}

function matches(row, filter) {
  const value = row[filter.column];
  // Some providers only let the model send filter values as text ("20", "Datong, Wanhua"): compare them as the column's type.
  const as = item => typeof value === 'number' && typeof item === 'string' && item.trim() !== '' && !Number.isNaN(Number(item)) ? Number(item) : item;
  const target = as(filter.value);
  switch (filter.op) {
    case '=': return value === target;
    case '!=': return value !== target;
    case '<': return value < target;
    case '<=': return value <= target;
    case '>': return value > target;
    case '>=': return value >= target;
    case 'in': return (Array.isArray(filter.value) ? filter.value : String(filter.value).split(',')).map(item => as(typeof item === 'string' ? item.trim() : item)).includes(value);
    default: return false;
  }
}

/**
 * Run an allowed plan. Groups smaller than the terms' minimum are withheld, never shown.
 * Every released group carries a fingerprint of the exact rows behind it, so a number can be traced back.
 */
// against: a plan whose release the caller already holds. A group whose rows, minus those of that release's visible
// groups inside it, would single out a few people is hidden too, so the two releases cannot be subtracted.
function evaluate(plan, rows, terms, { offers = true, against = null, cellsOnly = false } = {}) {
  const problems = checkTerms(plan, terms);
  if (problems.length) return { refused: true, problems, publisher: terms.publisher, dataset: terms.dataset };
  const groupBy = plan.groupBy ?? [];
  const groups = new Map();
  for (const row of rows) {
    if (!(plan.filters ?? []).every(filter => matches(row, filter))) continue;
    const key = JSON.stringify(groupBy.map(column => row[column]));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  // Primary suppression: groups below the minimum size.
  // A 0/1 measure summed is a count of people with that attribute. Hide the group when that count, or its complement,
  // is small but not zero: either would single out the few people who have (or lack) it.
  // ponytail: threshold heuristic, not l-diversity; a group where everyone shares the attribute is still released.
  const sensitive = Object.entries(terms.rules.minSensitiveCount ?? {}).filter(([column]) => plan.measures.some(measure => measure.column === column));
  const revealing = members => sensitive.some(([column, min]) => {
    const yes = members.reduce((sum, row) => sum + row[column], 0);
    const no = members.length - yes;
    return (yes > 0 && yes < min) || (no > 0 && no < min);
  });
  const cells = [...groups].map(([key, members]) => ({ values: JSON.parse(key), members, hidden: members.length < terms.rules.minGroupSize || revealing(members) }));
  const primary = cells.filter(cell => cell.hidden).length;
  let differencing = 0;
  const earlier = against && !checkTerms(against, terms).length ? evaluate(against, rows, terms, { offers: false, cellsOnly: true }).filter(cell => !cell.hidden) : [];
  for (const cell of cells) {
    if (cell.hidden || !earlier.length) continue;
    const mine = new Set(cell.members);
    const inside = earlier.filter(other => other.members.every(row => mine.has(row)));
    if (!inside.length) continue;
    const covered = new Set(inside.flatMap(other => other.members));
    const rest = cell.members.filter(row => !covered.has(row));
    if (rest.length && (rest.length < terms.rules.minGroupSize || revealing(rest))) { cell.hidden = true; differencing++; }
  }
  // Complementary suppression: within any row of the table (all grouping columns fixed but one), a single hidden cell
  // could be recovered by subtracting the others from a total. Hide the smallest other cell too, until no row has exactly one.
  // ponytail: greedy per-row heuristic, not an optimal suppression pattern; good enough for small tables.
  for (let changed = true; changed;) {
    changed = false;
    for (let d = 0; d < Math.max(1, groupBy.length); d++) {
      const rows = new Map();
      for (const cell of cells) {
        const rowKey = JSON.stringify(cell.values.filter((_, i) => i !== d));
        if (!rows.has(rowKey)) rows.set(rowKey, []);
        rows.get(rowKey).push(cell);
      }
      for (const row of rows.values()) {
        if (row.filter(cell => cell.hidden).length !== 1) continue;
        const partner = row.filter(cell => !cell.hidden).sort((a, b) => a.members.length - b.members.length)[0];
        if (partner) { partner.hidden = true; changed = true; }
      }
    }
  }
  if (cellsOnly) return cells;
  const released = [];
  let coveredRows = 0;
  for (const cell of cells) {
    if (cell.hidden) continue;
    const { members } = cell;
    coveredRows += members.length;
    const out = Object.fromEntries(groupBy.map((column, i) => [column, cell.values[i]]));
    for (const measure of plan.measures) {
      const values = members.map(row => row[measure.column]);
      const name = measure.as ?? (measure.fn === 'count' ? 'count' : `${measure.fn}_${measure.column}`);
      out[name] = measure.fn === 'count' ? members.length
        : measure.fn === 'sum' ? values.reduce((a, b) => a + b, 0)
        : measure.fn === 'avg' ? Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100
        : measure.fn === 'min' ? Math.min(...values) : Math.max(...values);
    }
    out._rows = members.length;
    out._source = sha256(members.map(row => row[terms.rowId]).sort().join('|'));
    released.push(out);
  }
  const matchedRows = cells.reduce((sum, cell) => sum + cell.members.length, 0);
  const withheld = cells.length - released.length;
  const coverage = { matchedRows, coveredRows, share: matchedRows ? Math.round(coveredRows / matchedRows * 1000) / 1000 : 1 };
  released.sort((a, b) => groupBy.map(c => String(a[c]).localeCompare(String(b[c]), undefined, { numeric: true })).find(x => x) ?? 0);
  const result = { refused: false, publisher: terms.publisher, dataset: terms.dataset, version: terms.version, minGroupSize: terms.rules.minGroupSize, groups: released, withheld, withheldBelowMinimum: primary, withheldToPreventSubtraction: withheld - primary - differencing, ...(against ? { withheldAgainstEarlier: differencing } : {}), coverage };
  // A counter-offer: when a plan hides most of its rows, the code names the coarser plans (the same plan, fewer grouping
  // columns) it would release more of, judged by the same rules, so an agent can ask again instead of giving up.
  // Coverage is rounded to 5% so the offers add no exact count a caller could subtract.
  // ponytail: subsets of the grouping only; coarser value bands (weeks to months) would need the publisher to define them.
  if (offers && groupBy.length > 1 && coverage.share < 0.8) {
    const counterOffers = [];
    for (let mask = 1; mask < (1 << groupBy.length) - 1; mask++) {
      const fewer = groupBy.filter((_, i) => mask & (1 << i));
      // Judged against this plan's own release: an offer never releases what subtraction from it would reveal.
      const alternative = evaluate({ ...plan, groupBy: fewer }, rows, terms, { offers: false, against: plan });
      if (!alternative.refused && alternative.coverage.share > coverage.share) counterOffers.push({ groupBy: fewer, released: alternative.groups.length, hidden: alternative.withheld, coverage: Math.round(alternative.coverage.share * 20) / 20 });
    }
    // Most grouping columns first; then the plan's leading columns ("by week and age band" offers "by week" first),
    // then the most coverage.
    const lead = offer => offer.groupBy.map(column => groupBy.indexOf(column));
    const earlier = (a, b) => lead(a).map((at, i) => at - lead(b)[i]).find(Boolean) ?? 0;
    counterOffers.sort((a, b) => b.groupBy.length - a.groupBy.length || earlier(a, b) || b.coverage - a.coverage);
    if (counterOffers.length) {
      result.counterOffers = counterOffers.slice(0, 3);
      // The same offer as one plain next step, which a small model acts on more reliably than a list.
      const [first] = result.counterOffers;
      result.nextStep = `Most of this plan was hidden (${Math.round(coverage.share * 100)}% of rows released). This publisher's code offers group by ${first.groupBy.join(' and ')}: ${first.released} groups, about ${Math.round(first.coverage * 100)}% of rows. To take it, call data_steward again with the same filters and measures, groupBy ${JSON.stringify(first.groupBy)}, and against set to this plan.`;
    }
  }
  return result;
}

/** Re-derive one released group's fingerprint, so the caller can confirm a cited number came from these rows. */
function fingerprint(rows, terms, groupValues, filters = []) {
  const members = rows.filter(row => filters.every(filter => matches(row, filter)) && Object.entries(groupValues).every(([column, value]) => row[column] === value));
  return { rows: members.length, source: sha256(members.map(row => row[terms.rowId]).sort().join('|')) };
}

/**
 * Keep a long release within what a model can read. The full counts stay; only the listed groups are shortened,
 * with a hint to filter. ponytail: a fixed 40; make it a terms setting if a publisher needs another limit.
 */
function capGroups(result, max = 40) {
  if (result.refused || !result.groups || result.groups.length <= max) return result;
  return { ...result, groups: result.groups.slice(0, max), groupsReleased: result.groups.length, shown: `Showing ${max} of ${result.groups.length} released groups. Add filters for what the request asked about.` };
}

// all: every released group, for code that joins releases (the page). A model gets at most 40, with a hint to filter.
// against: a plan the caller already holds the release of; groups that subtraction from it would reveal are hidden.
export class DataSteward { invoke(args) { const result = evaluate(args.plan ?? args, ROWS, TERMS, { against: args.plan ? args.against ?? null : null }); return args.all ? result : capGroups(result); } }
export class TraceNumber { invoke(args) { return fingerprint(ROWS, TERMS, args.group ?? {}, args.filters ?? []); } }
