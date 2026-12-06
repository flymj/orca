import { ipcRenderer } from 'electron'
import type {
  BuiltinImeApi,
  BuiltinImeAppConfig,
  BuiltinImeBinaryPayload,
  BuiltinImeIndexPayload,
  BuiltinImeSchemeId,
  PinyinDictionaryId
} from '../../../shared/builtin-ime/builtin-ime-contract'

export const builtinImeApi = {
  getConfig: (): Promise<BuiltinImeAppConfig> => ipcRenderer.invoke('builtinIme:getConfig'),
  readIndex: (scheme: BuiltinImeSchemeId): Promise<BuiltinImeIndexPayload> =>
    ipcRenderer.invoke('builtinIme:readIndex', scheme),
  readDictionary: (id: PinyinDictionaryId): Promise<BuiltinImeBinaryPayload> =>
    ipcRenderer.invoke('builtinIme:readDictionary', id),
  readBigram: (): Promise<BuiltinImeBinaryPayload> => ipcRenderer.invoke('builtinIme:readBigram')
} satisfies BuiltinImeApi
