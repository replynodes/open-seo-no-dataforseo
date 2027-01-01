import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PostMarkdown } from "./PostMarkdown";
import { readPostFile } from "./postText";

const render = (markdown: string) =>
  renderToStaticMarkup(createElement(PostMarkdown, null, markdown));

describe("PostMarkdown", () => {
  it("never outputs raw HTML or MDX tags", () => {
    const html = render(
      '<script>alert(1)</script>\n\n<img src="https://evil.test/a.png" onerror="alert(1)">\n\nText <iframe src="https://evil.test"></iframe> here.\n\n<Chart data={steal()} />',
    );
    expect(html).not.toMatch(/<script|<img|<iframe|onerror|<chart/i);
    expect(html).toContain("here.");
  });

  it("drops links that are not http(s)", () => {
    const html = render(
      "[a](javascript:alert(1)) [b](JaVaScRiPt:alert(1)) [c](data:text/html,x) <javascript:alert(1)>",
    );
    expect(html).not.toContain("href=");
  });

  it("loads images from replynodes.com only", () => {
    const html = render(
      [
        "![ok](https://replynodes.com/a.png)",
        "![relative](/images/b.png)",
        "![other](https://evil.test/c.png)",
        "![protocol-relative](//evil.test/d.png)",
        "![lookalike](https://replynodes.com.evil.test/e.png)",
        "![userinfo](https://replynodes.com@evil.test/f.png)",
        "![plain](http://replynodes.com/g.png)",
        "![inline](data:image/png;base64,AAAA)",
      ].join("\n\n"),
    );
    const sources = [...html.matchAll(/<img[^>]* src="([^"]*)"/g)].map(
      (match) => match[1],
    );
    expect(sources).toEqual([
      "https://replynodes.com/a.png",
      "https://replynodes.com/images/b.png",
    ]);
  });
});

describe("readPostFile", () => {
  it("reads front matter and drops MDX imports but keeps code", () => {
    const post = readPostFile(
      '---\ntitle: Sample\ndescription: About it\n---\nimport X from "./x"\n\nHello world.\n\n```js\nimport y from "y";\n```\n',
      "Fallback",
    );
    expect(post).toMatchObject({ title: "Sample", description: "About it" });
    expect(post.markdown).not.toContain('from "./x"');
    expect(post.markdown).toContain('import y from "y";');
  });
});
