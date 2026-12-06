import { useEffect, useState } from 'react'
import {
  builtinImePlan,
  type BuiltinImePlan,
  type PinyinDictionaryId
} from '../../../../../shared/builtin-ime/builtin-ime-contract'
import { readPinyinBigramEnabled, writePinyinBigramEnabled } from '@/lib/builtin-ime/bigram-storage'
import {
  isPinyinDictionaryId,
  readPinyinDictionaryChoice,
  resolvePinyinDictionary,
  writePinyinDictionaryChoice
} from '@/lib/builtin-ime/dictionary-storage'
import {
  builtinImePlatformDefault,
  parseBuiltinImePreference,
  readBuiltinImePreference,
  writeBuiltinImePreference,
  type BuiltinImePreference
} from '@/lib/builtin-ime/enabled-storage'
import { readPinyinFuzzyChoice, writePinyinFuzzyChoice } from '@/lib/builtin-ime/fuzzy-storage'
import { fetchBuiltinImeConfig } from '@/lib/builtin-ime/ime-config-client'
import {
  readPinyinLearningEnabled,
  requestClearPinyinLearning,
  writePinyinLearningEnabled
} from '@/lib/builtin-ime/learning-storage'
import { Button } from '../../ui/button'
import { Label } from '../../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Switch } from '../../ui/switch'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'

type FuzzyPreset = 'off' | 'common' | 'all'

const DICTIONARY_LABELS: Record<PinyinDictionaryId, string> = {
  'rime-ice': 'rime-ice（GPL-3.0，默认）',
  'rime-pinyin-simp': 'rime-pinyin-simp（Apache-2.0）'
}

const FUZZY_LABELS: Record<FuzzyPreset, string> = {
  off: '关闭 / Off',
  common: '常用 / Common (z/zh c/ch s/sh n/l an/ang en/eng in/ing)',
  all: '全部 / All (+ f/h r/l)'
}

const COMMON_FUZZY = ['an-ang', 'c-ch', 'en-eng', 'in-ing', 'n-l', 's-sh', 'z-zh']
const ALL_FUZZY = [...COMMON_FUZZY, 'f-h', 'r-l'].sort()

function presetOf(rules: readonly string[]): FuzzyPreset | null {
  const sorted = [...rules].sort().join(',')
  const tokens = rules.map((rule) => rule.trim().toLowerCase())
  if (tokens.length === 0 || (tokens.length === 1 && tokens[0] === 'off')) {
    return 'off'
  }
  if (tokens.length === 1 && (tokens[0] === 'common' || tokens[0] === 'all')) {
    return tokens[0]
  }
  if (sorted === COMMON_FUZZY.join(',')) {
    return 'common'
  }
  if (sorted === ALL_FUZZY.join(',')) {
    return 'all'
  }
  return null
}

function formatBigramSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return ''
  }
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function BuiltinImeSettings(): React.JSX.Element | null {
  const [plan, setPlan] = useState<BuiltinImePlan | null>(null)
  const [forced, setForced] = useState<'on' | 'off' | null>(null)
  const [preference, setPreference] = useState<BuiltinImePreference>(() =>
    readBuiltinImePreference()
  )
  const [dictionary, setDictionary] = useState<PinyinDictionaryId | null>(null)
  const [dictionaryChanged, setDictionaryChanged] = useState(false)
  const [fuzzy, setFuzzy] = useState<FuzzyPreset>('off')
  const [fuzzyCustom, setFuzzyCustom] = useState(false)
  const [fuzzyChanged, setFuzzyChanged] = useState(false)
  const [learningEnabled, setLearningEnabled] = useState(() => readPinyinLearningEnabled())
  const [learningCleared, setLearningCleared] = useState(false)
  const [bigramEnabled, setBigramEnabled] = useState(() => readPinyinBigramEnabled())

  useEffect(() => {
    let cancelled = false
    void fetchBuiltinImeConfig()
      .then((config) => {
        if (cancelled || !config?.builtin_ime) {
          return
        }
        const ime = config.builtin_ime
        if (ime.mode === 'off') {
          setForced('off')
        } else if (ime.mode === 'on' && ime.default_enabled === 'platform') {
          setForced(null)
        } else {
          setForced('on')
        }
        const nextPlan = builtinImePlan(config)
        setPlan(nextPlan)
        setDictionary(resolvePinyinDictionary(nextPlan, readPinyinDictionaryChoice())?.id ?? null)
        const rules = readPinyinFuzzyChoice() ?? nextPlan.pinyinFuzzyDefault
        const preset = presetOf(rules)
        setFuzzyCustom(preset === null)
        setFuzzy(preset ?? 'off')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  if (!plan) {
    return null
  }

  const effectiveNow = builtinImePlatformDefault() ? 'on' : 'off'
  const hasSmartPinyin = plan.pinyinDictionaries.length > 0
  const bigramSize = plan.pinyinBigram ? formatBigramSize(plan.pinyinBigram.bytes) : ''

  return (
    <SettingsGroup
      title="内置输入法 / Built-in Input Method"
      description="Pinyin and Wubi86 typing across terminals, chat, and editors. Automatic enables on Linux and keeps the system IME on macOS and Windows."
    >
      <SearchableSetting
        title="Built-in input method (Pinyin / Wubi)"
        description="Pinyin and Wubi typing inside Orca. Automatic keeps the system input method on macOS and Windows and uses the built-in one on Linux."
        keywords={[
          'ime',
          'input method',
          'chinese',
          'pinyin',
          'wubi',
          'wubi86',
          'linux',
          '输入法',
          '拼音',
          '五笔'
        ]}
        className="flex items-center justify-between gap-4 py-3"
      >
        <div className="space-y-0.5">
          <Label>内置输入法 / Built-in input method</Label>
          <p className="text-xs text-muted-foreground">
            {forced
              ? `由环境变量固定为${forced === 'on' ? '开启' : '关闭'} / set by host env: ${forced}`
              : `自动：当前平台默认为${effectiveNow === 'on' ? '开启' : '关闭'} / Automatic is ${effectiveNow} on this platform. Ctrl+Space 开关，Ctrl+\` 换方案，Shift 切换中/英`}
          </p>
        </div>
        <Select
          disabled={forced !== null}
          value={forced ?? preference}
          onValueChange={(next) => {
            const parsed = parseBuiltinImePreference(next)
            setPreference(parsed)
            writeBuiltinImePreference(parsed)
          }}
        >
          <SelectTrigger aria-label="Built-in input method" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Automatic (Linux on, macOS/Windows off)</SelectItem>
            <SelectItem value="on">On</SelectItem>
            <SelectItem value="off">Off</SelectItem>
          </SelectContent>
        </Select>
      </SearchableSetting>

      {hasSmartPinyin && dictionary ? (
        <SearchableSetting
          title="Pinyin dictionary"
          description="Choose the dictionary behind built-in smart pinyin input."
          keywords={['ime', 'pinyin', 'dictionary', 'rime-ice', 'rime-pinyin-simp', '词典', '拼音']}
          className="flex items-center justify-between gap-4 py-3"
        >
          <div className="space-y-0.5">
            <Label>拼音词典 / Pinyin dictionary</Label>
            <p className="text-xs text-muted-foreground">
              {dictionaryChanged
                ? '已保存，下次启动生效 / saved, takes effect after restart'
                : '下次启动生效 / takes effect after restart'}
            </p>
          </div>
          <Select
            value={dictionary}
            onValueChange={(next) => {
              if (!isPinyinDictionaryId(next)) {
                return
              }
              setDictionary(next)
              setDictionaryChanged(true)
              writePinyinDictionaryChoice(next)
            }}
          >
            <SelectTrigger aria-label="Pinyin dictionary" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {plan.pinyinDictionaries.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {DICTIONARY_LABELS[entry.id] ?? entry.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SearchableSetting>
      ) : null}

      {hasSmartPinyin ? (
        <SearchableSetting
          title="Fuzzy pinyin syllables"
          description="Match easily confused syllables such as z/zh, c/ch, s/sh, n/l, an/ang."
          keywords={['ime', 'pinyin', 'fuzzy', '模糊音', '拼音']}
          className="flex items-center justify-between gap-4 py-3"
        >
          <div className="space-y-0.5">
            <Label>模糊音 / Fuzzy syllables</Label>
            <p className="text-xs text-muted-foreground">
              {fuzzyChanged
                ? '已保存，立即生效 / saved, applies immediately'
                : '立即生效 / applies immediately'}
              {fuzzyCustom && !fuzzyChanged ? ' · 自定义 / custom list from host' : ''}
            </p>
          </div>
          <Select
            value={fuzzy}
            onValueChange={(next) => {
              if (next !== 'off' && next !== 'common' && next !== 'all') {
                return
              }
              setFuzzy(next)
              setFuzzyCustom(false)
              setFuzzyChanged(true)
              writePinyinFuzzyChoice(next)
            }}
          >
            <SelectTrigger aria-label="Fuzzy syllables" className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(FUZZY_LABELS) as FuzzyPreset[]).map((preset) => (
                <SelectItem key={preset} value={preset}>
                  {FUZZY_LABELS[preset]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SearchableSetting>
      ) : null}

      {hasSmartPinyin ? (
        <SearchableSetting
          title="Learn from pinyin selections"
          description="Rank chosen words higher and remember words you build. Stored locally in IndexedDB only."
          keywords={['ime', 'pinyin', 'learning', 'history', '学习', '词频']}
          className="flex items-center justify-between gap-4 py-3"
        >
          <div className="space-y-0.5">
            <Label>学习用户选词 / Learn from my selections</Label>
            <p className="text-xs text-muted-foreground">
              {learningCleared
                ? '已清除学习记录 / learned words cleared'
                : '数据仅保存在本机 IndexedDB，不上传 / Stored locally only, applies immediately'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Switch
              aria-label="Learn from my selections"
              checked={learningEnabled}
              onCheckedChange={(checked) => {
                setLearningEnabled(checked)
                writePinyinLearningEnabled(checked)
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                requestClearPinyinLearning()
                setLearningCleared(true)
              }}
            >
              清除 / Clear
            </Button>
          </div>
        </SearchableSetting>
      ) : null}

      {plan.pinyinBigram ? (
        <SearchableSetting
          title="Sentence language model (bigram)"
          description="Rank whole-sentence pinyin candidates by word transition probability."
          keywords={['ime', 'pinyin', 'bigram', 'sentence', '整句', '语言模型']}
          className="flex items-center justify-between gap-4 py-3"
        >
          <div className="space-y-0.5">
            <Label>整句语言模型 / Sentence language model (bigram)</Label>
            <p className="text-xs text-muted-foreground">
              {bigramSize
                ? `本地静态模型约 ${bigramSize} / Local static model (${bigramSize}), `
                : ''}
              不上传任何输入，立即生效 / applies immediately
            </p>
          </div>
          <Switch
            aria-label="Sentence language model (bigram)"
            checked={bigramEnabled}
            onCheckedChange={(checked) => {
              setBigramEnabled(checked)
              writePinyinBigramEnabled(checked)
            }}
          />
        </SearchableSetting>
      ) : null}
    </SettingsGroup>
  )
}
