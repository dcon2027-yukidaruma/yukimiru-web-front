import { expect, test } from "./test";

test("each public page includes noindex in its initial HTML", async ({
  request,
}) => {
  for (const path of ["/", "/settings/", "/history/"]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/html");
    expect(await response.text()).toMatch(
      /<meta\b[^>]*\bname="robots"[^>]*\bcontent="noindex"[^>]*>/i,
    );
  }
});
