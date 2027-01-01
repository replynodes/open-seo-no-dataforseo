import type { ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MARKDOWN_COMPONENTS } from "@/client/components/Markdown";
import { safeHttpUrl } from "@/shared/safe-url";

const SITE = "https://replynodes.com/";
const IMAGE_HOSTS = new Set(["replynodes.com", "www.replynodes.com"]);

/** The image's address, if it is served by our own site over https. */
function siteImageUrl(src: string): string | null {
  try {
    const url = new URL(src, SITE);
    if (url.protocol !== "https:" || !IMAGE_HOSTS.has(url.host)) return null;
    return safeHttpUrl(url.href);
  } catch {
    return null;
  }
}

function SiteImage({ src, alt }: ComponentPropsWithoutRef<"img">) {
  const url = typeof src === "string" && src ? siteImageUrl(src) : null;
  if (!url) {
    return MARKDOWN_COMPONENTS.img({ src, alt });
  }
  return (
    <img
      className="cp-image"
      src={url}
      alt={alt ?? ""}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  );
}

const COMPONENTS = { ...MARKDOWN_COMPONENTS, img: SiteImage };

/**
 * GitHub text as plain Markdown. It is untrusted: raw HTML and MDX tags are
 * skipped, only http(s) links work, and images load from our site only.
 */
export function PostMarkdown({ children }: { children: string }) {
  return (
    <div className="cp-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={COMPONENTS}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
