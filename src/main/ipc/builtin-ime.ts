import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import {
  isBuiltinImeSchemeId,
  isPinyinDictionaryId
} from '../../shared/builtin-ime/builtin-ime-contract'
import {
  getBuiltinImeConfig,
  readBuiltinImeBigram,
  readBuiltinImeDictionary,
  readBuiltinImeIndex
} from '../builtin-ime/builtin-ime-host'

export function registerBuiltinImeHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('builtinIme:getConfig', () => getBuiltinImeConfig())

  ipc.handle('builtinIme:readIndex', (_event, scheme: unknown) => {
    if (!isBuiltinImeSchemeId(scheme)) {
      throw new Error(`Invalid built-in IME scheme: ${String(scheme)}`)
    }
    return readBuiltinImeIndex(scheme)
  })

  ipc.handle('builtinIme:readDictionary', (_event, id: unknown) => {
    if (!isPinyinDictionaryId(id)) {
      throw new Error(`Invalid built-in IME pinyin dictionary: ${String(id)}`)
    }
    return readBuiltinImeDictionary(id)
  })

  ipc.handle('builtinIme:readBigram', () => readBuiltinImeBigram())
}
