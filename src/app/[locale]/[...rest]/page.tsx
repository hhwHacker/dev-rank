import { notFound } from "next/navigation";

/**
 * 兜底捕获 [locale] 下未匹配的子路由，确保进入带当前语言上下文的本地化 404 页面
 */
export default function CatchAllPage() {
  notFound();
}
