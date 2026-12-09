import crypto from "node:crypto";
import { and, eq, gte, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { submissions } from "@/db/schema";
import { submissionInputSchema } from "@/lib/validators";

const MAX_SUBMISSIONS_PER_HOUR = 10;
const WINDOW_MS = 60 * 60 * 1000;

// NOTE: 无数据库时的本地内存频控窗口，防止单机预览期被重复刷接口
const localRateWindow = new Map<string, number[]>();

function hashClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const rawIp =
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";
  const salt = process.env.RATE_LIMIT_SALT ?? "devrank-local-salt";
  return crypto.createHash("sha256").update(`${salt}:${rawIp}`).digest("hex");
}

function checkLocalRateLimit(ipHash: string): boolean {
  const now = Date.now();
  const recent = (localRateWindow.get(ipHash) ?? []).filter(
    (ts) => now - ts < WINDOW_MS
  );
  if (recent.length >= MAX_SUBMISSIONS_PER_HOUR) {
    localRateWindow.set(ipHash, recent);
    return false;
  }
  recent.push(now);
  localRateWindow.set(ipHash, recent);
  return true;
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "请求体必须为合法 JSON" },
      { status: 400 }
    );
  }

  // 蜜罐字段非空时静默返回成功但不落库，降低垃圾脚本探测效率
  if (
    typeof body === "object" &&
    body !== null &&
    "website" in body &&
    String((body as { website?: unknown }).website ?? "").trim().length > 0
  ) {
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  const parsed = submissionInputSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "参数校验失败";
    return NextResponse.json(
      { ok: false, message: firstIssue },
      { status: 400 }
    );
  }

  const ipHash = hashClientIp(request);
  const db = getDb();

  if (db) {
    try {
      const since = new Date(Date.now() - WINDOW_MS);
      const [countRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(submissions)
        .where(
          and(
            eq(submissions.submitterIpHash, ipHash),
            gte(submissions.createdAt, since)
          )
        );

      if ((countRow?.count ?? 0) >= MAX_SUBMISSIONS_PER_HOUR) {
        return NextResponse.json(
          { ok: false, message: "提交过于频繁，请一小时后再试" },
          { status: 429 }
        );
      }

      const [inserted] = await db
        .insert(submissions)
        .values({
          kind: parsed.data.kind,
          scenario: parsed.data.scenario,
          repoUrl: parsed.data.repoUrl,
          reason: parsed.data.reason,
          submitterIpHash: ipHash,
        })
        .returning({ id: submissions.id });

      return NextResponse.json(
        { ok: true, id: inserted.id, persisted: true },
        { status: 201 }
      );
    } catch (error) {
      console.error("[api/submissions] Database insert failed:", error);
      return NextResponse.json(
        { ok: false, message: "服务暂时繁忙，请稍后再试" },
        { status: 503 }
      );
    }
  }

  if (!checkLocalRateLimit(ipHash)) {
    return NextResponse.json(
      { ok: false, message: "提交过于频繁，请一小时后再试" },
      { status: 429 }
    );
  }

  return NextResponse.json(
    { ok: true, persisted: false },
    { status: 201 }
  );
}
