import { serializeJsonLd } from "@/lib/seo";

interface JsonLdScriptProps {
  data: Record<string, unknown>;
}

/**
 * 服务端安全输出 Schema.org JSON-LD 结构化数据脚本标签
 */
export function JsonLdScript({ data }: JsonLdScriptProps) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
