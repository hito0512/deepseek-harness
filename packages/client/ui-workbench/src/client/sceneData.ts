/**
 * Chrome labels shared by the scene stage and the scene AI composer.
 *
 * Kept in a `.ts` module (not JSX) so product copy stays out of components;
 * presentation code references typed fields, never literal UI text.
 * @module @deepseek-ai/dsh-client-ui-workbench/client/sceneData
 */

/**
 * Chrome labels for the scene stage and its AI composer. Kept beside the
 * read-only projection framing so presentation code references fields, never
 * literal product copy.
 */
export const CHROME = {
  cmd: {
    aiEmpty: '和命令台说一句话开始对话',
    aiThinking: '思考中…',
    placeholder: '说一句要办的事，我路由到对应场景（派单 / 通知 / 查收件箱）',
    imageUnsupported: '仅支持 PNG、JPG、WebP、GIF 格式的图片',
    imageRemove: '移除图片',
    imageAdd: '添加图片',
    chatLoading: '加载对话…',
    chatIdle: '还没有对话，发一句话开始',
  },
  scene: {
    aiPrefix: 'AI · ',
    identityHead: '职责卡',
    handoffHead: '交接',
    handoffNotes: [
      '身份卡与 §〇 交接由场景记忆域维护',
      '这里通过 memory RPC 读取绑定状态（state / fingerprint / §〇 年龄）',
      '完整 §〇 会注入本场景的 AI 对话',
    ],
    placeholder: '给这个场景的 AI 发消息 · 回车发送',
  },
} as const
