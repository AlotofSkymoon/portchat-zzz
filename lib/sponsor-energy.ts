/**
 * NodeLoc 能量赞助的共享常量。
 *
 * 单独拆一个文件：前端卡片也要显示金额，但 lib/nodeloc-energy.ts
 * 引了 Redis / 运行时配置等服务端模块，客户端组件不能 import 它，
 * 否则会把存储层打进浏览器 bundle。
 */
/** 每次赞助固定 50 NL */
export const SPONSOR_ENERGY_AMOUNT = 50;

/** 应用详情里写的汇率：1 CNY = 100 能量（可在管理员面板改） */
export const DEFAULT_ENERGY_PER_MONEY = 100;

/** 浏览器付款后回跳（下单时作为 return_url 传给平台，不用预先登记） */
export const SPONSOR_ENERGY_CALLBACK_PATH = "/api/sponsor/energy/callback";

/** 服务端异步通知（下单时作为 notify_url 传给平台） */
export const SPONSOR_ENERGY_NOTIFY_PATH = "/api/sponsor/energy/notify";

/** 下单金额：能量按应用汇率折成「应用所设币种」，两位小数 */
export function energyToMoney(energy: number, energyPerMoney: number): string {
  const rate = Number.isFinite(energyPerMoney) && energyPerMoney > 0 ? energyPerMoney : DEFAULT_ENERGY_PER_MONEY;
  return (energy / rate).toFixed(2);
}
