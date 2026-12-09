import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/submissions/route";

function makeRequest(payload: unknown, ip = "203.0.113.10"): NextRequest {
  return new NextRequest("http://localhost:3000/api/submissions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(payload),
  });
}

describe("POST /api/submissions 轻投稿接口", () => {
  it("接受合法 https 推荐请求并返回 201", async () => {
    const res = await POST(
      makeRequest(
        {
          kind: "Workflow",
          scenario: "全流程研发",
          repoUrl: "https://github.com/mattpocock/skills",
          reason: "从想法到交付的分流逻辑非常实用，强烈推荐收录",
        },
        "203.0.113.11"
      )
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
  });

  it("拒绝非法 http 链接与过短说明并返回 400", async () => {
    const res = await POST(
      makeRequest(
        {
          kind: "MCP",
          scenario: "文档查询",
          repoUrl: "http://insecure.example.com/repo",
          reason: "太短",
        },
        "203.0.113.12"
      )
    );
    expect(res.status).toBe(400);
  });

  it("命中蜜罐字段时静默返回 201 而不报错", async () => {
    const res = await POST(
      makeRequest(
        {
          kind: "Skill",
          scenario: "前端工程",
          repoUrl: "https://github.com/owner/repo",
          reason: "正常长度说明文本测试",
          website: "https://bot.spam",
        },
        "203.0.113.13"
      )
    );
    expect(res.status).toBe(201);
  });
});
