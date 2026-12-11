import {randomBytes} from "node:crypto";

const token = process.env.KAKAO_BOT_TOKEN;
if (!token) throw new Error("KAKAO_BOT_TOKEN 설정을 확인하세요.");
const marker = "방확인-" + randomBytes(3).toString("hex");
const socket = new WebSocket("wss://bot-gateway.kakao.com/gateway");
let found = false;
let heartbeat;
const timeout = setTimeout(() => socket.close(), 180_000);
socket.onmessage = ({data}) => {
  const {op, t, d} = JSON.parse(data);
  if (op === 10) {
    socket.send(JSON.stringify({op: 2, d: {token}}));
    heartbeat = setInterval(() => socket.send(JSON.stringify({op: 1})), d.heartbeat_interval * 0.8);
  } else if (op === 3) {
    console.log("대상 그룹방에서 봇을 @멘션하고 다음 문구를 보내세요:", marker);
  } else if (t === "MESSAGE_CREATE" && d.isChannelChatroom === false &&
      d.content?.includes(marker) && typeof d.botGroupKey === "string" && d.botGroupKey) {
    found = true;
    console.log("KAKAO_BOT_GROUP_KEY=" + d.botGroupKey);
    socket.close();
  }
};
socket.onclose = ({code}) => {
  clearInterval(heartbeat);
  clearTimeout(timeout);
  if (!found) {
    console.error("그룹 키 확인 전 연결 종료. 종료 코드:", code);
    process.exitCode = 1;
  }
};
