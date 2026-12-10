import crypto from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { LEADERBOARD_CACHE_TAG } from "@/lib/cache-tags";

function isAuthorized(request: NextRequest, expectedSecret: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;

  const provided = Buffer.from(header.slice(prefix.length));
  const expected = Buffer.from(expectedSecret);
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

/**
 * 内部缓存刷新接口：供 Railway Cron 每日同步或 content:sync 完成后精准失效榜单缓存
 */
export async function POST(request: NextRequest) {
  const secret = process.env.REVALIDATE_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { ok: false, message: "REVALIDATE_SECRET is not configured" },
      { status: 500 }
    );
  }

  if (!isAuthorized(request, secret)) {
    return NextResponse.json(
      { ok: false, message: "Unauthorized" },
      { status: 401 }
    );
  }

  let tags: string[] = [LEADERBOARD_CACHE_TAG];
  try {
    const body = (await request.json()) as { tags?: unknown };
    if (Array.isArray(body?.tags)) {
      const valid = body.tags.filter(
        (t): t is string => typeof t === "string" && t.trim().length > 0
      );
      if (valid.length > 0) tags = valid;
    }
  } catch {
    // 允许空请求体，默认刷新 leaderboard 标签
  }

  for (const tag of tags) {
    revalidateTag(tag, "max");
  }
  revalidatePath("/", "layout");
  revalidatePath("/sitemap.xml");

  return NextResponse.json({
    ok: true,
    revalidated: tags,
    timestamp: new Date().toISOString(),
  });
}
