/**
 * NodeLoc 能量赞助的共享常量。
 *
 * 单独拆一个文件：前端卡片也要显示金额，但 lib/nodeloc-energy.ts
 * 引了 Redis / 运行时配置等服务端模块，客户端组件不能 import 它，
 * 否则会把存储层打进浏览器 bundle。
 */
/** 每次赞助固定 50 NL */
export const SPONSOR_ENERGY_AMOUNT = 50;
/** 登记在 NodeLoc 支付应用里的回跳地址 */
export const SPONSOR_ENERGY_CALLBACK_PATH = "/api/sponsor/energy/callback";
