# Secrets and personal data

What ends up where:
- The **video** shows whatever the browser shows. Anything visible on screen is published.
- The **Playwright trace** (`.build/<demo>/test-results/**/trace.zip`) is off by default (`trace: false`) because it limits the screencast frame size. If you turn it on it contains DOM snapshots, screenshots, network requests with cookies and headers, and typed text. Never share or publish a trace.
- The **narration text** is sent to the speech server of `tts.baseURL`. With a server you run yourself (the default `localhost` address) nothing leaves your machine; with a hosted endpoint the text goes to that service.
- When a test fails, `.build/<demo>/diagnostics/` keeps a screenshot and the page text and accessibility snapshot of that moment. Password field values are replaced by `••••` and web addresses lose their query, fragment and credentials, but everything else on the page is there: review it before you share it.
- `.build/` is ignored by git. Keep it that way.

Rules
1. Record against a dedicated demo account and a demo dataset, never a real customer or your own account.
2. Do not put passwords, API keys or tokens in a spec file. Read them from environment variables or an untracked file (`.env`, `storage-state*.json` and `auth/` are in `.gitignore`).
3. If a login is needed, create a Playwright storage state once with a demo account, keep the file untracked, and never copy it into `.build/` or a report.
4. Hide sensitive values on screen before recording, for example blur them:
   ```ts
   await page.addStyleTag({ content: '.user-email, .account-id { filter: blur(6px); }' });
   ```
   or replace data with `page.route(...)` fixtures.
5. Keep `trace` off (the default) for recordings that contain sensitive data.
6. `pdg lint <demo>` warns when a narration contains an email address. It cannot see the screen: always watch the finished video once before publishing it.
7. Never put credentials into prompts or files that are sent to a language model (AI phase).
