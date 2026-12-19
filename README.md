# Task completion notifications

Pushes a notification after each completed main-session turn. Supported channels:

- WeCom group bot (text message, optional keyword)
- DingTalk custom bot (text message, optional signing secret and keyword)
- Feishu custom bot (text message, optional signing secret and keyword)
- SMTP email (plain-text message; built-in client, no extra package)
- Generic webhook (GET/POST, JSON/form/text body, custom headers, template variables)

## Install

This repository is a DSH plugin bundle. Clone it and add the folder to a DSH profile:

```sh
git clone https://github.com/nanguahui/dsh-completion-notify.git
dsh plugin --profile web add link:$(pwd)/dsh-completion-notify
```

You can also use the DSH web **Plugins** page to add this local folder, then reload DSH.

## Use

1. Open **Plugins**, select **Task completion notifications**, and use the settings on the bundle page.
2. Add at least one channel, fill in its fields, and select **Save settings**.
3. Select **Send test** on a channel to verify it. The test uses the form as it stands; select **Save settings** to keep edits. Deleting a channel also takes effect only after saving.
4. Completed top-level turns now push automatically. Subagent sessions are skipped.

The **AI summary** option is on by default. For each completed turn it makes one auxiliary request asking a model for a sentence of at most 40 Chinese characters. Turning **AI summary** off uses the last assistant reply directly. If the request is enabled but fails, times out after 15 seconds, or returns nothing, the plugin also falls back to the last assistant reply (trimmed to 320 characters) and finally to the fixed text “任务完成了”. The summary request is not written into the conversation history.

The summary model has three choices in the settings:

- **Follow the conversation model** (default): use the model from the current turn.
- **Choose automatically**: prefer lightweight models with flash, mini, or lite in the name; on failure try the DSH default model and then the conversation model.
- **Use a specific model**: choose one fixed model from the models configured in DSH.

Automatic candidates share one 15-second summary deadline; only after all candidates fail does the last-reply fallback run. The model list comes from the LLM providers registered in DSH; when none can be listed, the first two choices still work.

If **Wait until the task is fully idle** is enabled, a turn ending schedules a check about 1.5 seconds later; if the agent is still running, no notification is sent for that turn. This avoids a burst of notifications from a multi-turn automatic task. It is off by default.

**Also notify when a turn fails** is off by default. It covers only turns ending with an error; aborted, blocked, and max-token turns are skipped.

## Webhook template variables

`{{title}}`, `{{content}}`, `{{message}}`, `{{session}}`, `{{sessionId}}`, `{{turn}}`, `{{time}}`, `{{status}}`.

For JSON bodies, variables inside a JSON string are escaped as JSON text. For form bodies they are URL-encoded. For GET requests the template is appended to the URL as a query string, and placeholders in the URL itself are URL-encoded too.

Examples:

- Bark: URL `https://api.day.app/<key>/{{title}}/{{content}}` with method GET.
- PushPlus: URL `https://www.pushplus.plus/send`, JSON template `{"token":"<token>","title":"{{title}}","content":"{{message}}"}`.
- ServerChan: URL `https://sctapi.ftqq.com/<SendKey>.send`, form template `title={{title}}&desp={{message}}`.

## Storage and privacy

Channel definitions and their secrets are stored in the local DSH credential store under the plugin's own record, not in the profile patch file. The settings page never receives a saved secret; leaving a secret field blank keeps the stored value. To remove a saved secret, delete the channel and add it again.

When **AI summary** is enabled, an excerpt (up to 4,000 characters each) of the current turn's user request and final assistant reply is sent to the selected summary model (the conversation model by default) for that one auxiliary request. Notification text is sent to every enabled channel you configure. The plugin writes no files of its own.

The settings page's **Recent sends** shows each record's content source (AI summary / last reply fallback / fixed text / error notice / test), the summary model actually used, the summary failure reason, and an expandable copy of the pushed message. These diagnostics stay in memory only, up to 20 records (the page shows the latest 8), and clear when the plugin reloads or DSH restarts; the message may contain conversation content.

## Limits

- Extensions: if DSH exits before a queued notification is sent, that notification is lost; pending sends are not persisted across restarts.
- Only top-level sessions notify; subagent turns are ignored.
- The test button sends with one attempt. Normal notifications retry up to three times (1 s, 5 s, 15 s) for retryable failures.
- Turning the plugin off removes its `/api/completion-notify/*` settings endpoints and stops listening for turns.
