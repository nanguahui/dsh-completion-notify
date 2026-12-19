window.__ModuleLoader__.load({
  id: '@local/dsh-completion-notify',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React

    const NS = 'completionNotify'
    const API_BASE = '/api/completion-notify'
    const PACKAGE_NAME = '@local/dsh-completion-notify'

    const zh = {
      summary: '每轮回答结束后，通过已启用的通道推送任务完成通知。',
      loading: '正在读取设置…',
      loadFailed: '读取设置失败：',
      generalSection: '推送设置',
      enabled: '启用任务完成推送',
      enabledHint: '关闭后不再发送任何通知，通道配置会保留。',
      aiSummary: '让 AI 写一句完成摘要',
      aiSummaryHint: '每轮额外调用一次当前会话的模型，生成不超过 40 字的总结；关闭或失败时自动改用最后一条助手回复（截取 320 字）。',
      notifyOnFailure: '执行出错时也通知',
      notifyOnFailureHint: '只对出错结束的轮次生效；被中止、达到输出上限等情况不推送。',
      idleOnly: '等任务完全空闲再通知',
      idleOnlyHint: '连续自动跑多轮时只发最后一条；开启后通知会延迟约 1.5 秒。',
      channelsSection: '推送通道',
      channelsHint: '多个通道可同时开启，所有已开启的通道都会收到通知。密钥保存后不会显示，留空表示保持不变；如需删除已保存的密钥，删除该通道后重新添加。',
      noChannels: '还没有通道。从下面选择一种类型后点击“添加”。',
      addChannel: '添加通道',
      add: '添加',
      channelName: '通道名称',
      channelNamePlaceholder: '例如：工作群',
      type: '类型',
      channelEnabled: '启用',
      delete: '删除',
      deleteConfirm: '确定要删除这个通道吗？删除后需要保存设置才会生效。',
      test: '发送测试',
      testing: '发送中…',
      testSuccess: '测试通知已发送，请检查接收端。',
      testNotSaved: '当前修改尚未保存，请记得点“保存设置”。',
      testFailed: '测试发送失败：',
      save: '保存设置',
      saving: '保存中…',
      saved: '设置已保存。',
      retry: '重试',
      refreshing: '刷新中…',
      unsaved: '有未保存的更改',
      saveFailed: '保存失败：',
      refresh: '刷新发送记录',
      recentSection: '最近发送',
      noRecent: '还没有发送记录。',
      recentOk: '成功',
      recentFail: '失败',
      recentTest: '测试',
      secretSaved: '已保存，留空保持不变',
      selectType: '选择通道类型',
      hint_wecom: '在企业微信群中添加机器人，复制 Webhook 地址。若机器人设置了关键词，请填写同一个关键词。',
      hint_dingtalk: '在钉钉群中添加自定义机器人。安全设置若使用加签或关键词，请填写对应字段。',
      hint_feishu: '在飞书群中添加自定义机器人。安全设置若使用签名或关键词，请填写对应字段。',
      hint_email: 'QQ/163 邮箱需要开启 SMTP 并使用授权码；465 端口使用 SSL/TLS，587 端口通常关闭 SSL 并使用 STARTTLS。',
      hint_webhook: '可接 Bark、PushPlus、Server酱、ntfy、Gotify 等。模板变量：{{title}}、{{content}}、{{message}}、{{session}}、{{sessionId}}、{{turn}}、{{time}}、{{status}}；GET 时模板会拼到网址后面。',
      field_webhookUrl: 'Webhook 地址',
      field_keyword: '自定义关键词',
      field_secret: '签名密钥',
      field_smtpHost: 'SMTP 服务器',
      field_smtpPort: 'SMTP 端口',
      field_secure: '使用 SSL/TLS',
      field_username: '邮箱账号',
      field_password: '授权码/密码',
      field_from: '发件人',
      field_to: '收件人',
      field_url: 'Webhook 地址',
      field_method: '请求方法',
      field_contentType: '数据格式',
      field_headersText: '请求头',
      field_bodyTemplate: '内容模板',
      phWebhookUrl: 'https://...',
      phKeyword: '可选：机器人安全设置里的关键词',
      phSecretOptional: '可选：机器人加签密钥',
      phSmtpHost: '例如 smtp.qq.com',
      phPort: '465 或 587',
      phUsername: '完整邮箱地址',
      phPassword: 'SMTP 密码或授权码',
      phFrom: '留空则使用邮箱账号',
      phTo: '多个收件人用逗号或换行分隔',
      phUrl: 'https://...',
      phHeaders: '每行一个：Authorization: Bearer xxx',
      phBodyTemplate: '支持 {{title}}、{{content}}、{{message}}、{{session}}、{{time}}',
      type_wecom: '企业微信机器人',
      type_dingtalk: '钉钉机器人',
      type_feishu: '飞书机器人',
      type_email: '邮箱',
      type_webhook: '通用 Webhook',
      summaryModelSection: '摘要模型',
      summaryModelHint: '控制 AI 摘要使用哪个模型。下面的选项只影响摘要，不影响主对话。',
      summaryModelLabel: '摘要模型',
      modelFollow: '跟随会话模型',
      modelFollowHint: '使用当前这一轮会话的模型。',
      modelAuto: '自动选择',
      modelAutoHint: '优先找名称里带 flash、mini、lite 等字样的轻量模型；失败时依次尝试 DSH 默认模型和本次会话模型。',
      modelFixed: '指定模型',
      modelFixedHint: '始终使用下面选定的模型生成摘要。',
      modelSelect: '选择模型',
      modelSelectPlaceholder: '请选择模型',
      modelsLoading: '正在读取可用模型…',
      modelsFailed: '读取可用模型失败：',
      modelsEmpty: '当前没有读取到可用模型。可以先使用跟随会话模型或自动选择。',
      modelNotInList: '当前保存的模型（不在可用列表中）',
      sourceAiSummary: 'AI 摘要',
      sourceLastReply: '最后回复兜底',
      sourceFixed: '固定文案',
      sourceErrorTurn: '出错通知',
      sourceUnknown: '来源未知',
      summaryDisabled: 'AI 摘要关闭',
      summaryFailed: '摘要失败',
      summaryErrorLabel: '摘要失败原因：',
      viewPushedMessage: '查看推送正文',
    }

    const en = {
      summary: 'Sends a task-completed notification after each turn through your enabled channels.',
      loading: 'Loading settings…',
      loadFailed: 'Could not load settings: ',
      generalSection: 'Notification settings',
      enabled: 'Enable completion notifications',
      enabledHint: 'Turn off to stop all notifications; channel settings are kept.',
      aiSummary: 'Let the AI write a short completion summary',
      aiSummaryHint: 'Adds one small model call per turn using the model the conversation just used, limited to 40 Chinese characters. When off or on failure, uses the last assistant reply (first 320 characters).',
      notifyOnFailure: 'Also notify when a turn fails',
      notifyOnFailureHint: 'Applies only to turns that end with an error; aborted and max-token turns are skipped.',
      idleOnly: 'Wait until the task is fully idle',
      idleOnlyHint: 'Sends only the last turn when a task runs several turns automatically. Adds about 1.5 seconds of delay.',
      channelsSection: 'Push channels',
      channelsHint: 'Enable as many channels as you like; every enabled channel receives each notification. Saved secrets are never shown again; leave a secret field blank to keep it. To remove a saved secret, delete the channel and add it again.',
      noChannels: 'No channels yet. Choose a type below and select “Add”.',
      addChannel: 'Add channel',
      add: 'Add',
      channelName: 'Channel name',
      channelNamePlaceholder: 'For example: team group',
      type: 'Type',
      channelEnabled: 'Enabled',
      delete: 'Delete',
      deleteConfirm: 'Delete this channel? Save settings to make the removal permanent.',
      test: 'Send test',
      testing: 'Sending…',
      testSuccess: 'Test notification sent. Check the receiving service.',
      testNotSaved: 'Your edits are not saved yet; select “Save settings” to keep them.',
      testFailed: 'Test failed: ',
      save: 'Save settings',
      saving: 'Saving…',
      saved: 'Settings saved.',
      retry: 'Retry',
      refreshing: 'Refreshing…',
      unsaved: 'Unsaved changes',
      saveFailed: 'Could not save: ',
      refresh: 'Refresh send history',
      recentSection: 'Recent sends',
      noRecent: 'No sends yet.',
      recentOk: 'OK',
      recentFail: 'Failed',
      recentTest: 'Test',
      secretSaved: 'Saved; leave blank to keep',
      selectType: 'Choose a channel type',
      hint_wecom: 'Add a bot to a WeCom group and paste its webhook URL. If the bot uses a keyword, enter the same keyword.',
      hint_dingtalk: 'Add a custom bot to a DingTalk group. Fill in the signing secret or keyword when its security settings use them.',
      hint_feishu: 'Add a custom bot to a Feishu group. Fill in the signing secret or keyword when its security settings use them.',
      hint_email: 'SMTP must be enabled and an authorization code used where your mail provider requires one. Port 465 usually uses SSL/TLS; port 587 usually disables SSL and uses STARTTLS.',
      hint_webhook: 'Works with Bark, PushPlus, ServerChan, ntfy, Gotify, and more. Variables: {{title}}, {{content}}, {{message}}, {{session}}, {{sessionId}}, {{turn}}, {{time}}, {{status}}. For GET, the template is appended to the URL.',
      field_webhookUrl: 'Webhook URL',
      field_keyword: 'Custom keyword',
      field_secret: 'Signing secret',
      field_smtpHost: 'SMTP server',
      field_smtpPort: 'SMTP port',
      field_secure: 'Use SSL/TLS',
      field_username: 'Mailbox account',
      field_password: 'Authorization code or password',
      field_from: 'From',
      field_to: 'Recipients',
      field_url: 'Webhook URL',
      field_method: 'Method',
      field_contentType: 'Body format',
      field_headersText: 'Request headers',
      field_bodyTemplate: 'Body template',
      phWebhookUrl: 'https://...',
      phKeyword: 'Optional: keyword from the bot security settings',
      phSecretOptional: 'Optional: bot signing secret',
      phSmtpHost: 'For example smtp.qq.com',
      phPort: '465 or 587',
      phUsername: 'Full email address',
      phPassword: 'SMTP password or authorization code',
      phFrom: 'Leave blank to use the mailbox account',
      phTo: 'Separate recipients with commas or new lines',
      phUrl: 'https://...',
      phHeaders: 'One per line: Authorization: Bearer xxx',
      phBodyTemplate: 'Supports {{title}}, {{content}}, {{message}}, {{session}}, {{time}}',
      type_wecom: 'WeCom bot',
      type_dingtalk: 'DingTalk bot',
      type_feishu: 'Feishu bot',
      type_email: 'Email',
      type_webhook: 'Generic webhook',
      summaryModelSection: 'Summary model',
      summaryModelHint: 'Choose which model writes the AI summary. This does not change the conversation model.',
      summaryModelLabel: 'Summary model',
      modelFollow: 'Follow the conversation model',
      modelFollowHint: 'Use the model from the current turn.',
      modelAuto: 'Choose automatically',
      modelAutoHint: 'Prefers lightweight models with flash, mini, or lite in the name; on failure it tries the DSH default model and then the conversation model.',
      modelFixed: 'Use a specific model',
      modelFixedHint: 'Always use the model selected below for summaries.',
      modelSelect: 'Select a model',
      modelSelectPlaceholder: 'Select a model',
      modelsLoading: 'Loading available models…',
      modelsFailed: 'Could not load available models: ',
      modelsEmpty: 'No available models were found. You can still use the conversation model or automatic selection.',
      modelNotInList: 'saved model (not in the available list)',
      sourceAiSummary: 'AI summary',
      sourceLastReply: 'Last reply fallback',
      sourceFixed: 'Fixed text',
      sourceErrorTurn: 'Error notice',
      sourceUnknown: 'Unknown source',
      summaryDisabled: 'AI summary off',
      summaryFailed: 'summary failed',
      summaryErrorLabel: 'Summary failure: ',
      viewPushedMessage: 'View pushed message',
    }

    const TYPE_OPTIONS = ['wecom', 'dingtalk', 'feishu', 'email', 'webhook']

    const FIELD_DEFS = {
      wecom: [
        { key: 'webhookUrl', kind: 'password', secret: true, placeholder: 'phWebhookUrl' },
        { key: 'keyword', kind: 'text', placeholder: 'phKeyword' },
      ],
      dingtalk: [
        { key: 'webhookUrl', kind: 'password', secret: true, placeholder: 'phWebhookUrl' },
        { key: 'secret', kind: 'password', secret: true, placeholder: 'phSecretOptional' },
        { key: 'keyword', kind: 'text', placeholder: 'phKeyword' },
      ],
      feishu: [
        { key: 'webhookUrl', kind: 'password', secret: true, placeholder: 'phWebhookUrl' },
        { key: 'secret', kind: 'password', secret: true, placeholder: 'phSecretOptional' },
        { key: 'keyword', kind: 'text', placeholder: 'phKeyword' },
      ],
      email: [
        { key: 'smtpHost', kind: 'text', placeholder: 'phSmtpHost' },
        { key: 'smtpPort', kind: 'number', placeholder: 'phPort' },
        { key: 'secure', kind: 'checkbox' },
        { key: 'username', kind: 'text', placeholder: 'phUsername' },
        { key: 'password', kind: 'password', secret: true, placeholder: 'phPassword' },
        { key: 'from', kind: 'text', placeholder: 'phFrom' },
        { key: 'to', kind: 'textarea', span: true, placeholder: 'phTo' },
      ],
      webhook: [
        { key: 'url', kind: 'password', secret: true, placeholder: 'phUrl' },
        { key: 'method', kind: 'select', options: ['POST', 'GET'] },
        { key: 'contentType', kind: 'select', options: ['json', 'form', 'text'] },
        { key: 'headersText', kind: 'textarea', secret: true, span: true, placeholder: 'phHeaders' },
        { key: 'bodyTemplate', kind: 'textarea', span: true, placeholder: 'phBodyTemplate' },
      ],
    }

    const DEFAULT_VALUES = {
      wecom: { webhookUrl: '', keyword: '' },
      dingtalk: { webhookUrl: '', secret: '', keyword: '' },
      feishu: { webhookUrl: '', secret: '', keyword: '' },
      email: { smtpHost: '', smtpPort: 465, secure: true, username: '', password: '', from: '', to: '' },
      webhook: { url: '', method: 'POST', contentType: 'json', headersText: '', bodyTemplate: '' },
    }

    const DEFAULT_SETTINGS = {
      enabled: true,
      aiSummary: true,
      notifyOnFailure: false,
      idleOnly: false,
      summaryModelMode: 'follow-session',
      summaryProvider: '',
      summaryModel: '',
    }

    function newId() {
      try {
        if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
          return globalThis.crypto.randomUUID()
        }
      } catch {
        // fall through
      }
      return `ch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    }

    async function callApi(path, init) {
      let response
      try {
        response = await fetch(`${API_BASE}/${path}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          ...init,
        })
      } catch (error) {
        throw new Error(error && error.message ? error.message : String(error))
      }
      let data
      try {
        data = await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
      if (!response.ok || !data || data.ok !== true) {
        throw new Error(data && data.error ? data.error : `HTTP ${response.status}`)
      }
      return data.value
    }

    function channelForWire(channel) {
      return {
        id: channel.id,
        type: channel.type,
        name: channel.name || '',
        enabled: channel.enabled !== false,
        values: { ...(channel.values || {}) },
      }
    }

    const CSS = `
      .dsh-cn-root { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
      .dsh-cn-root * { box-sizing: border-box; }
      .dsh-cn-section { margin: 0 0 18px; }
      .dsh-cn-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
      .dsh-cn-section-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .dsh-cn-desc { margin: 0 0 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
      .dsh-cn-switch-list { display: flex; flex-direction: column; gap: 2px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); padding: 4px 12px; }
      .dsh-cn-switch-row { display: flex; align-items: flex-start; gap: 10px; padding: 10px 0; }
      .dsh-cn-switch-row + .dsh-cn-switch-row { border-top: 1px solid var(--dsw-alias-border-l1); }
      .dsh-cn-switch-row .dsh-cn-toggle { margin-top: 2px; }
      .dsh-cn-switch-text { min-width: 0; }
      .dsh-cn-switch-title { display: block; color: var(--dsw-alias-label-primary); }
      .dsh-cn-switch-hint { display: block; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; margin-top: 2px; }
      .dsh-cn-channel { border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); padding: 12px 14px 14px; margin-bottom: 12px; }
      .dsh-cn-channel-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
      .dsh-cn-channel-title { display: flex; align-items: center; gap: 8px; flex: 1 1 200px; min-width: 0; font-weight: 600; }
      .dsh-cn-channel-title span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsh-cn-badge { flex: none; border-radius: 999px; padding: 1px 8px; font-size: 11px; font-weight: 500; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-module-platform); }
      .dsh-cn-check { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
      .dsh-cn-check .dsh-cn-toggle { flex: none; }
      .dsh-cn-actions { display: flex; gap: 8px; align-items: center; }
      .dsh-cn-btn { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
      .dsh-cn-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
      .dsh-cn-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .dsh-cn-btn:disabled { opacity: 0.55; cursor: default; }
      .dsh-cn-btn-primary { background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-label-primary)); border-color: transparent; color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-base)); font-weight: 600; }
      .dsh-cn-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-label-secondary)); }
      .dsh-cn-btn-danger { color: var(--dsw-alias-state-error-primary); }
      .dsh-cn-hint { margin: 4px 0 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
      .dsh-cn-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
      .dsh-cn-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
      .dsh-cn-span { grid-column: 1 / -1; }
      .dsh-cn-label { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.4; }
      .dsh-cn-input { width: 100%; height: 34px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.5; }
      .dsh-cn-input:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary); }
      textarea.dsh-cn-input { height: auto; min-height: 68px; padding: 8px 10px; resize: vertical; }
      .dsh-cn-check-field { display: flex; flex-direction: row; align-items: center; gap: 8px; padding-top: 22px; color: var(--dsw-alias-label-primary); }
      .dsh-cn-check-field .dsh-cn-toggle { flex: none; }
      .dsh-cn-toggle { appearance: none; -webkit-appearance: none; flex: none; width: 36px; height: 20px; border-radius: 999px; background: var(--dsw-alias-label-dimmed); position: relative; cursor: pointer; margin: 0; padding: 0; transition: background-color .18s; vertical-align: middle; }
      .dsh-cn-toggle::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-bg-layer-3); transition: transform .18s, background-color .18s; box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent); }
      .dsh-cn-toggle:checked { background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-label-primary)); }
      .dsh-cn-toggle:checked::after { transform: translateX(16px); background: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-layer-3)); }
      .dsh-cn-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .dsh-cn-toggle:disabled { opacity: .45; cursor: default; }
      .dsh-cn-add { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 4px; }
      .dsh-cn-add select { width: auto; min-width: 180px; }
      .dsh-cn-footer { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding-top: 4px; }
      .dsh-cn-notice { color: var(--dsw-alias-state-success-primary); font-size: 12px; }
      .dsh-cn-error { color: var(--dsw-alias-state-error-primary); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .dsh-cn-recent { list-style: none; padding: 0; margin: 0; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
      .dsh-cn-recent li { padding: 8px 12px; font-size: 12px; color: var(--dsw-alias-label-secondary); border-top: 1px solid var(--dsw-alias-border-l1); }
      .dsh-cn-recent li:first-child { border-top: 0; }
      .dsh-cn-recent-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
      .dsh-cn-recent-ok { color: var(--dsw-alias-state-success-primary); }
      .dsh-cn-recent-fail { color: var(--dsw-alias-state-error-primary); }
      .dsh-cn-recent-error { margin-top: 4px; overflow-wrap: anywhere; color: var(--dsw-alias-state-error-primary); }
      .dsh-cn-recent-details { margin-top: 6px; }
      .dsh-cn-recent-details summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dsh-cn-recent-message { margin: 6px 0 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 260px; overflow: auto; }
      @media (max-width: 640px) {
        .dsh-cn-grid { grid-template-columns: 1fr; }
        .dsh-cn-span { grid-column: auto; }
        .dsh-cn-channel-head { align-items: flex-start; }
      }
    `

    function Field(props) {
      const { field, channel, t, onValue } = props
      const id = `dsh-cn-${channel.id}-${field.key}`
      const value = channel.values ? channel.values[field.key] : ''
      const label = t(`field_${field.key}`)
      if (field.kind === 'checkbox') {
        return h('div', { className: 'dsh-cn-field dsh-cn-check-field' },
          h('input', {
            id,
            type: 'checkbox',
            role: 'switch',
            className: 'dsh-cn-toggle',
            'aria-checked': value === true,
            'aria-label': label,
            checked: value === true,
            onChange: event => onValue(field.key, event.target.checked),
          }),
          h('label', { htmlFor: id, className: 'dsh-cn-label' }, label),
        )
      }
      if (field.kind === 'select') {
        return h('div', { className: 'dsh-cn-field' },
          h('label', { htmlFor: id, className: 'dsh-cn-label' }, label),
          h('select', {
            id,
            className: 'dsh-cn-input',
            value: value === undefined || value === null ? field.options[0] : value,
            onChange: event => onValue(field.key, event.target.value),
          }, field.options.map(option => h('option', { key: option, value: option }, option))),
        )
      }
      const savedSecret = field.secret && channel.secretSet && channel.secretSet[field.key] === true
      const placeholder = t(field.placeholder)
      const className = field.span ? 'dsh-cn-field dsh-cn-span' : 'dsh-cn-field'
      const common = {
        id,
        className: 'dsh-cn-input',
        value: value === undefined || value === null ? '' : value,
        placeholder,
        onChange: event => onValue(field.key, event.target.value),
      }
      const input = field.kind === 'textarea'
        ? h('textarea', { ...common, rows: field.key === 'bodyTemplate' ? 4 : 2, spellCheck: false })
        : h('input', {
            ...common,
            type: field.kind === 'password' ? 'password' : (field.kind === 'number' ? 'number' : 'text'),
            min: field.kind === 'number' ? 1 : undefined,
            max: field.kind === 'number' ? 65535 : undefined,
            step: field.kind === 'number' ? 1 : undefined,
            autoComplete: field.kind === 'password' ? 'off' : undefined,
            spellCheck: false,
          })
      return h('div', { className },
        h('label', { htmlFor: id, className: 'dsh-cn-label' }, label),
        input,
        savedSecret ? h('span', { className: 'dsh-cn-label' }, t('secretSaved')) : null,
      )
    }

    function SettingsView(props) {
      const { t, view } = props
      const [loading, setLoading] = useState(true)
      const [ready, setReady] = useState(false)
      const [settings, setSettings] = useState({ ...DEFAULT_SETTINGS })
      const [channels, setChannels] = useState([])
      const [recent, setRecent] = useState([])
      const [newType, setNewType] = useState('wecom')
      const [dirty, setDirty] = useState(false)
      const [busy, setBusy] = useState(false)
      const [testBusy, setTestBusy] = useState({})
      const [testResults, setTestResults] = useState({})
      const [refreshing, setRefreshing] = useState(false)
      const [availableModels, setAvailableModels] = useState([])
      const [modelsLoading, setModelsLoading] = useState(true)
      const [modelsError, setModelsError] = useState('')
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')

      const applySnapshot = (value) => {
        setSettings(value.settings || { ...DEFAULT_SETTINGS })
        setChannels(Array.isArray(value.channels) ? value.channels : [])
        setRecent(Array.isArray(value.recent) ? value.recent : [])
      }

      useEffect(() => {
        let cancelled = false
        callApi('state')
          .then(value => {
            if (cancelled) return
            applySnapshot(value)
            setReady(true)
            setLoading(false)
          })
          .catch(caught => {
            if (cancelled) return
            setError(t('loadFailed') + (caught && caught.message ? caught.message : String(caught)))
            setLoading(false)
          })
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        const timer = setInterval(() => {
          callApi('state')
            .then(value => {
              if (Array.isArray(value.recent)) setRecent(value.recent)
            })
            .catch(() => {})
        }, 10000)
        return () => clearInterval(timer)
      }, [])
      useEffect(() => {
        let cancelled = false
        callApi('models')
          .then(value => {
            if (cancelled) return
            setAvailableModels(Array.isArray(value.models) ? value.models : [])
            setModelsError('')
          })
          .catch(caught => {
            if (cancelled) return
            setModelsError(caught && caught.message ? caught.message : String(caught))
          })
          .finally(() => {
            if (!cancelled) setModelsLoading(false)
          })
        return () => { cancelled = true }
      }, [])


      if (view === 'summary') return h('span', null, t('summary'))

      const changeSetting = (key, value) => {
        setSettings(previous => ({ ...previous, [key]: value }))
        setDirty(true)
        setNotice('')
      }

      const changeChannel = (id, patch) => {
        setChannels(previous => previous.map(channel => channel.id === id ? { ...channel, ...patch } : channel))
        setDirty(true)
        setNotice('')
      }

      const changeValue = (id, key, value) => {
        setChannels(previous => previous.map(channel => channel.id === id
          ? { ...channel, values: { ...(channel.values || {}), [key]: value } }
          : channel))
        setDirty(true)
        setNotice('')
      }

      const addChannel = () => {
        const channel = {
          id: newId(),
          type: newType,
          name: '',
          enabled: true,
          values: { ...(DEFAULT_VALUES[newType] || {}) },
          secretSet: {},
        }
        setChannels(previous => [...previous, channel])
        setDirty(true)
        setNotice('')
      }

      const removeChannel = (id) => {
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('deleteConfirm'))) return
        setChannels(previous => previous.filter(channel => channel.id !== id))
        setTestResults(previous => {
          const next = { ...previous }
          delete next[id]
          return next
        })
        setDirty(true)
        setNotice('')
      }

      const save = async () => {
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const value = await callApi('save', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ settings, channels: channels.map(channelForWire) }),
          })
          applySnapshot(value)
          setDirty(false)
          setNotice(t('saved'))
        } catch (caught) {
          setError(t('saveFailed') + (caught && caught.message ? caught.message : String(caught)))
        } finally {
          setBusy(false)
        }
      }

      const testChannel = async (channel) => {
        setTestBusy(previous => ({ ...previous, [channel.id]: true }))
        setError('')
        setNotice('')
        setTestResults(previous => {
          const next = { ...previous }
          delete next[channel.id]
          return next
        })
        try {
          await callApi('test', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ channel: channelForWire(channel) }),
          })
          setTestResults(previous => ({
            ...previous,
            [channel.id]: {
              ok: true,
              message: dirty ? `${t('testSuccess')} ${t('testNotSaved')}` : t('testSuccess'),
            },
          }))
        } catch (caught) {
          setTestResults(previous => ({
            ...previous,
            [channel.id]: {
              ok: false,
              message: t('testFailed') + (caught && caught.message ? caught.message : String(caught)),
            },
          }))
        } finally {
          setTestBusy(previous => {
            const next = { ...previous }
            delete next[channel.id]
            return next
          })
        }
      }

      const refresh = async () => {
        setRefreshing(true)
        try {
          const value = await callApi('state')
          if (Array.isArray(value.recent)) setRecent(value.recent)
        } catch (caught) {
          setError(t('loadFailed') + (caught && caught.message ? caught.message : String(caught)))
        } finally {
          setRefreshing(false)
        }
      }

      const retryLoad = async () => {
        setLoading(true)
        setError('')
        setNotice('')
        try {
          const value = await callApi('state')
          applySnapshot(value)
          setReady(true)
          setModelsLoading(true)
          callApi('models')
            .then(modelsValue => {
              setAvailableModels(Array.isArray(modelsValue.models) ? modelsValue.models : [])
              setModelsError('')
            })
            .catch(caught => {
              setModelsError(caught && caught.message ? caught.message : String(caught))
            })
            .finally(() => setModelsLoading(false))
        } catch (caught) {
          setError(t('loadFailed') + (caught && caught.message ? caught.message : String(caught)))
        } finally {
          setLoading(false)
        }
      }


      const summaryModelMode = settings.summaryModelMode || 'follow-session'
      const modelModeHint = summaryModelMode === 'auto'
        ? t('modelAutoHint')
        : summaryModelMode === 'fixed'
          ? t('modelFixedHint')
          : t('modelFollowHint')
      const modelSelectValue = settings.summaryProvider && settings.summaryModel
        ? JSON.stringify([settings.summaryProvider, settings.summaryModel])
        : ''
      const modelOptions = availableModels.map(model => ({
        value: JSON.stringify([model.provider, model.model]),
        label: `${model.providerName} · ${model.modelName} (${model.provider}/${model.model})`,
      }))
      if (modelSelectValue !== '' && !modelOptions.some(option => option.value === modelSelectValue)) {
        modelOptions.unshift({
          value: modelSelectValue,
          label: `${settings.summaryProvider}/${settings.summaryModel} · ${t('modelNotInList')}`,
        })
      }
      const recentSourceLabel = (entry) => {
        if (entry.test || entry.contentSource === 'test') return t('recentTest')
        if (entry.contentSource === 'ai-summary') {
          return entry.summaryRoute
            ? `${t('sourceAiSummary')} · ${entry.summaryRoute.provider}/${entry.summaryRoute.model}`
            : t('sourceAiSummary')
        }
        if (entry.contentSource === 'last-reply') {
          const suffix = entry.summaryStatus === 'disabled'
            ? ` · ${t('summaryDisabled')}`
            : entry.summaryStatus === 'failed' ? ` · ${t('summaryFailed')}` : ''
          return `${t('sourceLastReply')}${suffix}`
        }
        if (entry.contentSource === 'fixed') {
          return `${t('sourceFixed')}${entry.summaryStatus === 'failed' ? ` · ${t('summaryFailed')}` : ''}`
        }
        if (entry.contentSource === 'error') return t('sourceErrorTurn')
        return t('sourceUnknown')
      }

      const switchRow = (key, titleKey, hintKey) => h('div', { className: 'dsh-cn-switch-row', key },
        h('input', {
          id: `dsh-cn-${key}`,
          type: 'checkbox',
          role: 'switch',
          className: 'dsh-cn-toggle',
          'aria-checked': settings[key] === true,
          checked: settings[key] === true,
          onChange: event => changeSetting(key, event.target.checked),
        }),
        h('div', { className: 'dsh-cn-switch-text' },
          h('label', { htmlFor: `dsh-cn-${key}`, className: 'dsh-cn-switch-title' }, t(titleKey)),
          h('span', { className: 'dsh-cn-switch-hint' }, t(hintKey)),
        ),
      )

      if (loading) {
        return h('div', { className: 'dsh-cn-root' },
          h('style', null, CSS),
          h('p', { className: 'dsh-cn-desc', role: 'status' }, t('loading')),
        )
      }
      if (!ready) {
        return h('div', { className: 'dsh-cn-root' },
          h('style', null, CSS),
          error ? h('p', { className: 'dsh-cn-error', role: 'alert' }, error) : null,
          h('button', {
            type: 'button',
            className: 'dsh-cn-btn dsh-cn-btn-primary',
            style: { marginTop: '10px' },
            onClick: () => { void retryLoad() },
          }, t('retry')),
        )
      }

      return h('div', { className: 'dsh-cn-root' },
        h('style', null, CSS),
        h('section', { className: 'dsh-cn-section' },
          h('div', { className: 'dsh-cn-section-head' }, h('h4', { className: 'dsh-cn-section-title' }, t('generalSection'))),
          h('p', { className: 'dsh-cn-desc' }, t('summary')),
          h('div', { className: 'dsh-cn-switch-list' },
            switchRow('enabled', 'enabled', 'enabledHint'),
            switchRow('aiSummary', 'aiSummary', 'aiSummaryHint'),
            switchRow('notifyOnFailure', 'notifyOnFailure', 'notifyOnFailureHint'),
            switchRow('idleOnly', 'idleOnly', 'idleOnlyHint'),
          ),
        ),
        h('section', { className: 'dsh-cn-section' },
          h('div', { className: 'dsh-cn-section-head' }, h('h4', { className: 'dsh-cn-section-title' }, t('summaryModelSection'))),
          h('p', { className: 'dsh-cn-desc' }, t('summaryModelHint')),
          h('div', { className: 'dsh-cn-field' },
            h('label', { htmlFor: 'dsh-cn-summary-model-mode', className: 'dsh-cn-label' }, t('summaryModelLabel')),
            h('select', {
              id: 'dsh-cn-summary-model-mode',
              className: 'dsh-cn-input',
              value: summaryModelMode,
              onChange: event => changeSetting('summaryModelMode', event.target.value),
            },
              h('option', { value: 'follow-session' }, t('modelFollow')),
              h('option', { value: 'auto' }, t('modelAuto')),
              h('option', { value: 'fixed' }, t('modelFixed')),
            ),
            h('span', { className: 'dsh-cn-label' }, modelModeHint),
          ),
          summaryModelMode === 'fixed'
            ? h('div', { className: 'dsh-cn-field', style: { marginTop: '12px' } },
                h('label', { htmlFor: 'dsh-cn-summary-model', className: 'dsh-cn-label' }, t('modelSelect')),
                modelsLoading
                  ? h('p', { className: 'dsh-cn-hint' }, t('modelsLoading'))
                  : h('select', {
                      id: 'dsh-cn-summary-model',
                      className: 'dsh-cn-input',
                      value: modelSelectValue,
                      onChange: event => {
                        if (event.target.value === '') {
                          setSettings(previous => ({ ...previous, summaryProvider: '', summaryModel: '' }))
                        } else {
                          try {
                            const parsed = JSON.parse(event.target.value)
                            if (Array.isArray(parsed) && typeof parsed[0] === 'string' && typeof parsed[1] === 'string') {
                              changeSetting('summaryProvider', parsed[0])
                              changeSetting('summaryModel', parsed[1])
                            }
                          } catch {
                            // malformed option values leave the selection unchanged
                          }
                        }
                        setDirty(true)
                        setNotice('')
                      },
                    },
                      h('option', { value: '' }, t('modelSelectPlaceholder')),
                      modelOptions.map(option => h('option', { key: option.value, value: option.value }, option.label)),
                    ),
                modelsError ? h('p', { className: 'dsh-cn-hint' }, t('modelsFailed') + modelsError) : null,
                !modelsLoading && !modelsError && availableModels.length === 0
                  ? h('p', { className: 'dsh-cn-hint' }, t('modelsEmpty'))
                  : null,
              )
            : null,
        ),
        h('section', { className: 'dsh-cn-section' },
          h('div', { className: 'dsh-cn-section-head' },
            h('h4', { className: 'dsh-cn-section-title' }, t('channelsSection')),
            dirty ? h('span', { className: 'dsh-cn-desc' }, t('unsaved')) : null,
          ),
          h('p', { className: 'dsh-cn-desc' }, t('channelsHint')),
          channels.length === 0
            ? h('p', { className: 'dsh-cn-hint' }, t('noChannels'))
            : channels.map(channel => h('div', { className: 'dsh-cn-channel', key: channel.id },
                h('div', { className: 'dsh-cn-channel-head' },
                  h('div', { className: 'dsh-cn-channel-title' },
                    h('span', { className: 'dsh-cn-badge' }, t(`type_${channel.type}`)),
                    h('span', null, channel.name || t(`type_${channel.type}`)),
                  ),
                  h('label', { className: 'dsh-cn-check' },
                    h('input', {
                      type: 'checkbox',
                      role: 'switch',
                      className: 'dsh-cn-toggle',
                      'aria-checked': channel.enabled !== false,
                      'aria-label': `${t('channelEnabled')} ${channel.name || t(`type_${channel.type}`)}`,
                      checked: channel.enabled !== false,
                      onChange: event => changeChannel(channel.id, { enabled: event.target.checked }),
                    }),
                    t('channelEnabled'),
                  ),
                  h('div', { className: 'dsh-cn-actions' },
                    h('button', {
                      type: 'button',
                      className: 'dsh-cn-btn',
                      disabled: Boolean(testBusy[channel.id]),
                      onClick: () => { void testChannel(channel) },
                    }, testBusy[channel.id] ? t('testing') : t('test')),
                    h('button', {
                      type: 'button',
                      className: 'dsh-cn-btn dsh-cn-btn-danger',
                      onClick: () => removeChannel(channel.id),
                    }, t('delete')),
                  ),
                ),
                h('p', { className: 'dsh-cn-hint' }, t(`hint_${channel.type}`)),
                h('div', { className: 'dsh-cn-grid' },
                  h('div', { className: 'dsh-cn-field' },
                    h('label', { htmlFor: `dsh-cn-${channel.id}-name`, className: 'dsh-cn-label' }, t('channelName')),
                    h('input', {
                      id: `dsh-cn-${channel.id}-name`,
                      className: 'dsh-cn-input',
                      type: 'text',
                      value: channel.name || '',
                      placeholder: t('channelNamePlaceholder'),
                      onChange: event => changeChannel(channel.id, { name: event.target.value }),
                    }),
                  ),
                  (FIELD_DEFS[channel.type] || []).map(field => h(Field, {
                    key: `${channel.id}-${field.key}`,
                    field,
                    channel,
                    t,
                    onValue: (key, value) => changeValue(channel.id, key, value),
                  })),
                ),
                testResults[channel.id]
                  ? h('p', {
                      className: testResults[channel.id].ok ? 'dsh-cn-notice' : 'dsh-cn-error',
                      role: testResults[channel.id].ok ? 'status' : 'alert',
                      style: { margin: '10px 0 0' },
                    }, testResults[channel.id].message)
                  : null,
              )),
          h('div', { className: 'dsh-cn-add' },
            h('label', { htmlFor: 'dsh-cn-new-type', className: 'dsh-cn-label' }, t('type')),
            h('select', {
              id: 'dsh-cn-new-type',
              className: 'dsh-cn-input',
              value: newType,
              onChange: event => setNewType(event.target.value),
            }, TYPE_OPTIONS.map(type => h('option', { key: type, value: type }, t(`type_${type}`)))),
            h('button', { type: 'button', className: 'dsh-cn-btn', onClick: addChannel }, t('add')),
          ),
        ),
        h('div', { className: 'dsh-cn-footer' },
          h('button', { type: 'button', className: 'dsh-cn-btn dsh-cn-btn-primary', onClick: () => { void save() }, disabled: busy }, busy ? t('saving') : t('save')),
          dirty ? h('span', { className: 'dsh-cn-desc' }, t('unsaved')) : null,
        ),
        notice ? h('p', { className: 'dsh-cn-notice', role: 'status' }, notice) : null,
        error ? h('p', { className: 'dsh-cn-error', role: 'alert' }, error) : null,
        h('section', { className: 'dsh-cn-section', style: { marginTop: '18px' } },
          h('div', { className: 'dsh-cn-section-head' },
            h('h4', { className: 'dsh-cn-section-title' }, t('recentSection')),
            h('button', {
              type: 'button',
              className: 'dsh-cn-btn',
              disabled: refreshing,
              onClick: () => { void refresh() },
            }, refreshing ? t('refreshing') : t('refresh')),
          ),
          recent.length === 0
            ? h('p', { className: 'dsh-cn-hint' }, t('noRecent'))
            : h('ul', { className: 'dsh-cn-recent' }, recent.slice(0, 8).map((entry, index) => h('li', { key: `${entry.at || ''}-${entry.channelId || ''}-${index}` },
                h('div', { className: 'dsh-cn-recent-head' },
                  h('span', null, entry.channelName || t(`type_${entry.type}`)),
                  h('span', { className: 'dsh-cn-badge' }, recentSourceLabel(entry)),
                  h('span', null, new Date(entry.at).toLocaleString()),
                  h('span', { className: entry.ok ? 'dsh-cn-recent-ok' : 'dsh-cn-recent-fail' }, entry.ok ? t('recentOk') : t('recentFail')),
                ),
                !entry.ok && entry.error ? h('div', { className: 'dsh-cn-recent-error' }, entry.error) : null,
                entry.summaryError ? h('div', { className: 'dsh-cn-recent-error' }, t('summaryErrorLabel') + entry.summaryError) : null,
                entry.message ? h('details', { className: 'dsh-cn-recent-details' },
                  h('summary', null, t('viewPushedMessage')),
                  h('pre', { className: 'dsh-cn-recent-message' }, entry.message),
                ) : null,
              ))),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'completion-notify: dictionaries')
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: PACKAGE_NAME,
          locale: NS,
        }, SettingsView))
      },
    }
  },
})
