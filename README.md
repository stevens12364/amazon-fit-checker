<img src="extension/icons/icon-128.png" width="72" alt="">

# Amazon Fit Checker

**Find products that fit a sentence, not just a search term.** An independent Microsoft Edge sidebar for checking Amazon search results or a product’s selected option with Google Gemini Decision. English and 简体中文. Bring your own compatible Gemini API key. Google may charge for use.

**试试这句话：**「三人位沙发，宽度至少 2 米，预算不超过 2,000 美元。」扩展会读取详情和图库，在搜索页标出匹配程度。点击侧栏中的「上一个 / 下一个」可以定位候选商品。价格按读取到的当前选项判断，无法确认的价格不算满足预算。

## Install / 安装

1. Extract the extension ZIP from Releases. If using the source checkout, choose the `extension/` subfolder instead.  下载并解压发布包，或使用源码的 `extension/` 子目录。
2. In `edge://extensions`, enable Developer mode and select **Load unpacked**. Choose the folder containing `manifest.json`.  打开开发人员模式，选择「加载解压缩的扩展」，选中直接包含 `manifest.json` 的目录。
3. Open the extension, choose **Settings** and select a language. Read the [privacy notice](PRIVACY.md), enter your own key and opt in to Gemini analysis. Save.  在设置中选择语言、阅读数据说明、填写自己的密钥并勾选授权，保存设置。
4. Open or refresh a supported Amazon search or product page. Type your criteria and start analysis.  打开或刷新 Amazon 搜索页或商品详情页，输入要求并开始分析。

## How it works / 工作方式

- Reads product sections, the selected offer, rating and up to six gallery images per item. The search view fetches detail pages without switching tabs. Unavailable details are flagged and excluded from model judgment.
- Sends shared instructions and separately numbered questions to Google. Answers map back to each product by ID. Oversized inputs can split into smaller batches. With the sidebar open, newly loaded items on the same search page use the same criteria and skip saved ASINs. Starting a fresh scan can incur new charges.
- Shows match probability separately from confidence, plus reported token usage and a local cost estimate. Results may be wrong. Verify variants, dimensions, price, shipping and taxes on the actual offer before buying. The extension does not check out, enumerate every variant, bypass challenges or guarantee savings.
- 同一页向下滚动时，仅自动分析尚无结果的新商品。重新手动开始可能产生新的请求。符合概率和模型置信度不同，价格、变体和尺寸以购买时的实际选项为准。用量和费用仅供参考。

## Data and permissions / 数据和权限

Your key, preferences and compact results are stored in the local Edge profile. The extension sends criteria, product information and available images directly to Google when authorized. It has no publisher backend, analytics or advertising. Revoke in Settings and clear the key and history separately. Do not put personal information in criteria or secrets in an issue. See [Privacy / 隐私政策](PRIVACY.md) and [permission details](store/submission.md).

## Development

No runtime dependencies or build step to run unpacked. Run the offline tests using Node.js 22+ and build the upload ZIP with Python 3.10+:

```sh
node --test extension/tests/page-identity.test.js extension/tests/regression.test.mjs
python tools/package.py
```

The ZIP under `dist/` is built from an explicit allowlist. Tests use simulated browser APIs and synthetic responses, never a real API key. Please report problems in GitHub Issues with the extension version, locale and a minimal, redacted example.

[MIT](LICENSE). Independent community project. Not affiliated with or endorsed by Amazon, Google or Microsoft.
