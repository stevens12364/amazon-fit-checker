# Edge Add-ons · Amazon Fit Checker

Visibility: Public. Category: Shopping. Platforms: desktop Edge with side panel support. Use the English and Simplified Chinese descriptions in `en.txt` and `zh-CN.txt`. Use `logo-300.png` for both locales. The upload package is the versioned ZIP from `python tools/package.py`. Store assets are uploaded separately.

**Single purpose:** Compare the selected Amazon product or currently loaded Amazon search results against shopping criteria typed in the Edge sidebar.

**Privacy:** Public `PRIVACY.md` on the main branch of the project repository. Website: public repository. Support: repository Issues. Open the public privacy link without signing in before submission.

## Permission justifications

- activeTab: recognize the user-selected tab after toolbar activation and recover product annotations there when needed.
- storage: save the user's own key, consent, thresholds, language, criteria and compact results locally so the sidebar can reopen without repeating analysis.
- sidePanel: show criteria, results, usage and navigation next to the shopping page.
- scripting: reapply the bundled highlighter and scroll to saved product cards on supported Amazon tabs when an existing page has lost its original renderer.
- Amazon marketplace content scripts: find loaded result cards and selected product details, restore markers and handle same-page navigation. Only the listed Amazon storefronts are supported.
- Amazon image hosts: download product gallery images for the comparison without cookies.
- generativelanguage.googleapis.com: submit the comparison to Google's Gemini Decisions API only after opt-in, with the user's own key.

**Remote code:** No. Packaged JS and CSS only. Product text, image bytes and JSON responses are data, never executable instructions.

**Data declarations to review:** authentication information (Gemini API key), website content (product text and images), shopping criteria and user activity (analysis selections), visited pages (analyzed Amazon URLs stored locally). User-supplied text can contain personal information. Data is used to provide the requested comparison, not for advertising, sale or unrelated tracking. Check the current form and review its attestations before signing.

**Search terms:** product matching; shopping; Amazon; sidebar; Gemini. 中文：商品筛选；购物；亚马逊；侧栏；Gemini。

## Certification notes

No publisher login is required. The extension uses a customer's own Google Gemini API key with access to gemini-decision-1. A publisher credential cannot be shared because it grants access to a separately billed Google project. Reviewers may use a test key for their own authorized project. No key is bundled. Use the language selector for English or Simplified Chinese.

1. Open a supported Amazon search page (e.g. search for a sofa on Amazon.com) and click the extension icon. With no key, open Settings from the sidebar. Inspect the disclosure and privacy policy. Saving without opt-in should be blocked.
2. For an online check, supply the test key, opt in and save. Open a single product first to limit usage. Enter “three seats and at least two meters wide” and start the check. Verify the displayed match and image count or the unavailable-detail notice.
3. On a search page start a scan, then navigate to the next match. Scroll to load more products if available. Results for saved IDs should be reused for the same criteria. Page layouts, API access and local Amazon availability vary. No order or cart action is needed.
4. Uncheck analysis in Settings. New Gemini requests should stop. Clear history and remove the local key.
