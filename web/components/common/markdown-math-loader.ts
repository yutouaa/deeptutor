import type { ComponentType } from 'react'

export type MarkdownMathPlugins = {
  remarkMath?: unknown
  /** 把公式节点换成 <dt-math> 的 rehype 插件，配合 MathNode（见 MathNode.tsx）。 */
  rehypeMath?: unknown
  mathNode?: ComponentType<any>
}

let plugins: MarkdownMathPlugins | null = null
let pluginsPromise: Promise<void> | null = null

/**
 * Load remark-math + our KaTeX node ahead of a transcript that contains maths.
 * Rendering the raw `$...$` first and swapping in KaTeX a frame later changes
 * the line boxes (and therefore the auto-scroll position), which is a CLS
 * source on narrow screens.
 *
 * 官方这里加载的是 rehype-katex；我们用 MathNode 代替它，公式只排版一次，
 * 流式输出时不再反复重排（见 MathNode.tsx）。
 */
export function preloadMarkdownMath(): Promise<void> {
  if (plugins) return Promise.resolve()
  pluginsPromise ??= Promise.all([import('remark-math'), import('./MathNode')]).then(
    ([remarkMath, mathModule]) => {
      plugins = {
        remarkMath: remarkMath.default,
        rehypeMath: mathModule.rehypeMathNode,
        mathNode: mathModule.MathNode,
      }
    },
    (error: unknown) => {
      // 首页空闲时就会先取一次；那次断网，不能让后面的公式也跟着失败。
      pluginsPromise = null
      throw error
    }
  )
  return pluginsPromise
}

export function getMarkdownMathPlugins(): MarkdownMathPlugins | null {
  return plugins
}

export function resetMarkdownMathAfterFailure(): void {
  pluginsPromise = null
}
