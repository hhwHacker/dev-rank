import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

/**
 * 基于 next-intl 路由配置生成的语言感知导航 API，自动处理 / 与 /en 前缀与 NEXT_LOCALE Cookie
 */
export const { Link, redirect, usePathname, useRouter, getPathname } =
  createNavigation(routing);
