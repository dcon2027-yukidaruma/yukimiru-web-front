import { expect, test } from "./test";

test("static pages expose a share preview with a 1200x630 social card", async ({
  request,
}) => {
  const imageUrl = "https://yukimiru.iy0306.com/social-card.png?v=lucide";
  for (const path of ["/", "/settings/", "/history/"]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(
      '<meta property="og:title" content="ユキミル | 屋根雪モニター"',
    );
    expect(html).toContain(
      '<meta property="og:description" content="屋根雪の計測データと積雪深、降雪・除雪の見通しを確認できます。"',
    );
    expect(html).toContain(
      '<meta property="og:url" content="https://yukimiru.iy0306.com/"',
    );
    expect(html).toContain('<meta property="og:site_name" content="ユキミル"');
    expect(html).toContain('<meta property="og:locale" content="ja_JP"');
    expect(html).toContain('<meta property="og:type" content="website"');
    expect(html).toContain(`<meta property="og:image" content="${imageUrl}"`);
    expect(html).toContain('<meta property="og:image:width" content="1200"');
    expect(html).toContain('<meta property="og:image:height" content="630"');
    expect(html).toContain(
      '<meta property="og:image:alt" content="ユキミルのロゴ"',
    );
    expect(html).toContain(
      '<meta name="twitter:card" content="summary_large_image"',
    );
    expect(html).toContain(
      '<meta name="twitter:description" content="屋根雪の計測データと積雪深、降雪・除雪の見通しを確認できます。"',
    );
    expect(html).toContain(`<meta name="twitter:image" content="${imageUrl}"`);
  }

  const image = await request.get("/social-card.png?v=lucide");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toContain("image/png");
  const png = await image.body();
  expect(png.subarray(0, 8)).toEqual(
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
});
