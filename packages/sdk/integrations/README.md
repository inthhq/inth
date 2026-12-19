<p align="center">
  <a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fintegrations">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-dark.png">
      <img src="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-light.png" alt="Inth: the privacy platform for websites and apps">
    </picture>
  </a>
</p>

# @inth/integrations: Cookie consent integrations for analytics, ads and widgets

<p>
<a href="https://www.npmjs.com/package/@inth/integrations"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/npm/%40inth%2Fintegrations.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/npm/%40inth%2Fintegrations.svg?variant=outline&mode=light" alt="Latest NPM Version"></picture></a>
<a href="https://github.com/inthhq/inth"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=light" alt="Stars"></picture></a>
<a href="https://github.com/inthhq/inth/blob/main/LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=light" alt="License"></picture></a>
<a href="https://inth.com/discord"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=light" alt="Discord"></picture></a>
<a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fintegrations"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=dark"><img src="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=light" alt="Made by Inth"></picture></a>
</p>

Cookie consent integrations for Google Tag Manager, GA4, Google Ads, Meta Pixel, Wisepops popups, Attentive email and SMS marketing, Customer.io, analytics tools, pixels, tag managers, and widgets. Control when scripts load and send visitors' choices through Google Consent Mode v2 and other vendor consent APIs.

## Key features

- Most loaders run when the visitor's consent policy allows their category. A few, such as Google Tag Manager, load immediately and pass permission updates to the vendor's consent API
- Prebuilt script loaders for popular analytics, advertising, marketing, and functional tools
- Google Tag Manager support with Google Consent Mode v2 defaults and consent updates
- Google Analytics 4 and Google Ads support through gtag.js
- Consent-gated Meta Pixel and conversion pixel loading
- Supported vendors include Google Tag Manager, Meta Pixel, OpenAI Pixel, Amplitude, FullStory, Heap, PostHog, TikTok Pixel, LinkedIn Insights, Microsoft UET, X Pixel, Reddit Pixel, Snapchat Pixel, Ada, Intercom, Crisp, ActiveCampaign, Gorgias Chat, Zendesk Messaging, Attentive, Customer.io, Insider, Klaviyo, Appcues, Wisepops, and more

## Documentation

See the [documentation](https://inth.com/docs/sdk/integrations/overview) for guides, API reference, and examples.

## Integrations

- **Google Tag Manager**: Sends current permissions through Google Consent Mode v2; configure consent checks for non-Google tags ([guide](https://inth.com/docs/sdk/integrations/google-tag-manager))
- **Cloudflare Zaraz**: Maps Inth effective permissions to Zaraz purpose IDs for tools managed in Cloudflare ([guide](https://inth.com/docs/sdk/integrations/cloudflare-zaraz))
- **Google Analytics 4 + Google Ads (gtag.js)**: Consent Mode v2 defaults and consent updates when users make a choice ([guide](https://inth.com/docs/sdk/integrations/google-tag))
- **Conversion pixels**: Meta Pixel, OpenAI Pixel, Pinterest Tag, TikTok Pixel, LinkedIn Insights, Microsoft UET (Microsoft Ads), X Pixel, Reddit Pixel, Snapchat Pixel
- **PostHog**: Loads before or after measurement consent, with switches that stop PostHog downloading its surveys, heatmaps, dead clicks and web vitals modules or requesting `/flags` ([guide](https://inth.com/docs/sdk/integrations/posthog))
- **Analytics**: Amplitude, FullStory, Heap, Segment, Statable, RudderStack, Hightouch, Mixpanel, Microsoft Clarity, Hotjar, Lucky Orange, Plausible, Fathom, Matomo, Umami, Vercel Analytics, Vercel Speed Insights, OneDollarStats
- **Experimentation and personalization**: Adobe Target, Appcues, Dynamic Yield, Optimizely Web Experimentation and Wisepops. Wisepops waits for marketing consent by default; the others wait for experience consent ([guide](https://inth.com/docs/sdk/integrations/overview#experimentation-and-personalization))
- **Sentry**: Loads Sentry from its CDN or works with your own SDK; Session Replay and user data wait for measurement, and error monitoring can too ([guide](https://inth.com/docs/sdk/integrations/sentry))
- **Email and SMS**: ActiveCampaign site tracking, loaded after marketing consent ([guide](https://inth.com/docs/sdk/integrations/activecampaign)); Attentive loads after marketing consent and requires a page reload on withdrawal; Customer.io loads after marketing consent by default ([guide](https://inth.com/docs/sdk/integrations/customer-io)). Insider, loaded after marketing consent; Klaviyo loads only once marketing and measurement are both allowed; Marketo Munchkin and Salesforce Account Engagement load after marketing consent ([guide](https://inth.com/docs/sdk/integrations/overview#email-and-sms))
- **Chat widgets**: Ada, Intercom, Crisp, Front Chat, Gorgias Chat, Zendesk Messaging
- **Shopify**: Sends Inth consent to Shopify's Customer Privacy API from a Hydrogen storefront ([guide](https://inth.com/docs/sdk/integrations/shopify))
- **HubSpot**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/hubspot))
- **Default**: Pixel after measurement consent or standalone Forms SDK after functionality consent, with configurable categories and an opt-in always mode for the Pixel ([guide](https://inth.com/docs/sdk/integrations/default-com))
- **The Trade Desk**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/the-trade-desk))
- **LiveIntent**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/liveintent))
- **AdRoll**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/adroll))
- **Vector**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/vector))
- **RB2B**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/rb2b))
- **Amazon Ads**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/amazon-ads))
- **Clay**: Loads after marketing consent ([guide](https://inth.com/docs/sdk/integrations/clay))
- **Pendo**: Loads after measurement consent; stops and resumes event sending when consent changes ([guide](https://inth.com/docs/sdk/integrations/pendo))

## Example

```ts
import { googleTagManager } from '@inth/integrations/google-tag-manager'
import { metaPixel } from '@inth/integrations/meta-pixel'

const scripts = [
  googleTagManager({ id: 'GTM-XXXXXX' }),
  metaPixel({ pixelId: '000000000000000' }),
]
```

## Docs for AI agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/integrations/AGENTS.md`. It indexes every guide in `node_modules/@inth/integrations/docs/`.

On the web, every page of the [Inth docs](https://inth.com/docs) has a Markdown version, and [llms.txt](https://inth.com/docs/llms.txt) lists them all.

## Support

- Join our [Discord community](https://inth.com/discord)
- Open an issue on our [GitHub repository](https://github.com/inthhq/inth/issues)
- Visit [inth.com](https://inth.com) and use the chat widget
- Contact our support team via email [support@inth.com](mailto:support@inth.com)

## Contributing

- Read the [contribution guidelines](https://github.com/inthhq/inth/blob/main/.github/CONTRIBUTING.md) before you open a pull request
- Open an issue or pull request on [GitHub](https://github.com/inthhq/inth)

## Security

Do not open a public issue for a security vulnerability. Report it privately through [GitHub's vulnerability reporting](https://github.com/inthhq/inth/security/advisories/new). We examine every valid report.

- Do not share the vulnerability in public forums, issues, or pull requests
- Give the steps to reproduce it and the versions it affects
- Give us time to release a fix before you disclose it

## License

[Apache License 2.0](https://github.com/inthhq/inth/blob/main/LICENSE)

---

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fintegrations)**
