const test = require("node:test");
const assert = require("node:assert/strict");
const { sameAmazonPage, pageIdentity } = require("../page-identity.js");

test("Amazon search page identity ignores tracking, recommendation, and sorting parameters", () => {
  const original = "https://www.amazon.com/s?k=sofa&page=1&crid=ABC&qid=123&ref=sr_pg_1";
  const changed = "https://www.amazon.com/s?k=Sofa&s=exact-aware-popularity-rank&xpid=XYZ&sprefix=sofa";
  assert.equal(sameAmazonPage(original, changed), true);
  assert.equal(pageIdentity(original), "https://amazon.com/s?k=sofa&i=&page=1");
});

test("search identity changes when the search term, department, or result page changes", () => {
  const original = "https://www.amazon.com/s?k=sofa&i=furniture&page=1";
  assert.equal(sameAmazonPage(original, "https://www.amazon.com/s?k=chair&i=furniture&page=1"), false);
  assert.equal(sameAmazonPage(original, "https://www.amazon.com/s?k=sofa&i=garden&page=1"), false);
  assert.equal(sameAmazonPage(original, "https://www.amazon.com/s?k=sofa&i=furniture&page=2"), false);
});

test("page 1 is equivalent whether Amazon includes its explicit page parameter", () => {
  assert.equal(
    sameAmazonPage("https://www.amazon.com/s?k=sofa", "https://amazon.com/s?k=sofa&page=1"),
    true
  );
});

test("product identity follows ASIN and marketplace", () => {
  assert.equal(
    sameAmazonPage(
      "https://www.amazon.com/dp/B012345678?ref=abc",
      "https://amazon.com/gp/product/B012345678?psc=1&xpid=xyz"
    ),
    true
  );
  assert.equal(
    sameAmazonPage("https://www.amazon.com/dp/B012345678", "https://www.amazon.co.uk/dp/B012345678"),
    false
  );
  assert.equal(
    sameAmazonPage("https://www.amazon.com/dp/B012345678", "https://www.amazon.com/dp/B087654321"),
    false
  );
});

test("invalid URLs and non-Amazon pages never match", () => {
  assert.equal(sameAmazonPage("not a URL", "https://www.amazon.com/s?k=sofa"), false);
  assert.equal(sameAmazonPage("https://example.com/s?k=sofa", "https://example.com/s?k=sofa"), false);
});
