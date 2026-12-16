/** The built-in web AI site descriptors, in registration order. */

import { chatglm } from './chatglm.ts'
import { deepseek } from './deepseek.ts'
import { doubao } from './doubao.ts'
import { kimi } from './kimi.ts'
import { tongyi } from './tongyi.ts'

/** Every built-in site, in registration order. */
export const BUILTIN_SITES = [deepseek, doubao, tongyi, chatglm, kimi]
