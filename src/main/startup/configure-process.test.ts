import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { captureOrcaRootTraceAtEntry } from '../agent-hooks/installation/orca-root-trace'
import {
  configureOrcaUserDataPathEnv,
  enableMainProcessGpuFeatures,
  patchPackagedProcessPath,
  shouldDisableHttp2ForElectronNetworking
} from './configure-process'
import { readActiveProfileId } from './network-compatibility/http1-compatibility-profile-state'

const gpuHarness = vi.hoisted(() => {
  const switches = new Map<string, string>()
  return {
    switches,
    disableHardwareAcceleration: vi.fn(),
    commandLine: {
      hasSwitch: (name: string) => switches.has(name),
      getSwitchValue: (name: string) => switches.get(name) ?? '',
      appendSwitch: (name: string, value?: string) => {
        switches.set(name, value ?? '')
      }
    }
  }
})

vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getPath: () => '/qa/user-data',
    getName: () => 'Orca',
    disableHardwareAcceleration: gpuHarness.disableHardwareAcceleration,
    commandLine: gpuHarness.commandLine
  }
}))
vi.mock('../agent-hooks/installation/orca-root-trace', () => ({
  captureOrcaRootTraceAtEntry: vi.fn(),
  desktopOrcaEntryTraceInput: () => [[], []]
}))
vi.mock('./network-compatibility/http1-compatibility-profile-state', () => ({
  readActiveProfileId: vi.fn(),
  hasMissingProfileStateDatabaseWithRetainedAuthority: () => false,
  readPersistedHttp1CompatibilityMode: () => false
}))
vi.mock('./network-compatibility/http1-compatibility-marker', () => ({
  readHttp1CompatibilityMarker: () => null
}))
vi.mock('./linux-display/current-linux-wayland-session', () => ({
  isCurrentLinuxWaylandSession: () => false
}))
vi.mock('./linux-display/single-i915-gpu', () => ({
  hasSingleI915Gpu: () => false
}))

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')
const originalPath = process.env.PATH
const originalPathCapital = process.env.Path
const originalDisableGpu = process.env.ORCA_DISABLE_GPU

const originalUserDataPath = process.env.ORCA_USER_DATA_PATH

afterEach(() => {
  vi.mocked(readActiveProfileId).mockReset()
  vi.mocked(captureOrcaRootTraceAtEntry).mockReset()
  if (originalUserDataPath === undefined) {
    delete process.env.ORCA_USER_DATA_PATH
  } else {
    process.env.ORCA_USER_DATA_PATH = originalUserDataPath
  }
  if (originalPlatform) {
    Object.defineProperty(process, 'platform', originalPlatform)
  }
  process.env.PATH = originalPath
  if (originalPathCapital === undefined) {
    delete process.env.Path
  } else {
    process.env.Path = originalPathCapital
  }
  if (originalDisableGpu === undefined) {
    delete process.env.ORCA_DISABLE_GPU
  } else {
    process.env.ORCA_DISABLE_GPU = originalDisableGpu
  }
  gpuHarness.switches.clear()
  gpuHarness.disableHardwareAcceleration.mockClear()
})

it('prepends Windows shims and appends npm, pnpm, and Yarn bins behind the inherited PATH', () => {
  const home = homedir()
  const system = 'C:\\Windows\\System32'
  Object.defineProperty(process, 'platform', { configurable: true, value: 'win32' })
  delete process.env.Path
  process.env.PATH = system

  patchPackagedProcessPath()

  const segments = (process.env.PATH ?? '').split(';')
  for (const shim of [join(home, '.volta', 'bin'), join(home, '.local', 'bin')]) {
    expect(segments.indexOf(shim)).toBeGreaterThan(-1)
    expect(segments.indexOf(shim)).toBeLessThan(segments.indexOf(system))
  }
  for (const fallback of [
    join(home, 'AppData', 'Roaming', 'npm'),
    join(home, 'AppData', 'Local', 'pnpm'),
    join(home, 'AppData', 'Local', 'Yarn', 'bin')
  ]) {
    expect(segments.indexOf(fallback)).toBeGreaterThan(segments.indexOf(system))
  }
})

it('a saved launch reads no profile index before the instance lock', () => {
  vi.mocked(readActiveProfileId).mockReturnValue('local-default')
  configureOrcaUserDataPathEnv()
  expect(readActiveProfileId).not.toHaveBeenCalled()
  expect(captureOrcaRootTraceAtEntry).toHaveBeenCalledTimes(1)
  shouldDisableHttp2ForElectronNetworking()
  expect(readActiveProfileId).toHaveBeenCalledTimes(1)
})

it('defaults Linux to software compositing when no GPU override is set', () => {
  Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' })
  delete process.env.ORCA_DISABLE_GPU

  enableMainProcessGpuFeatures()

  expect(gpuHarness.disableHardwareAcceleration).toHaveBeenCalledTimes(1)
  expect(gpuHarness.commandLine.hasSwitch('disable-gpu')).toBe(true)
  expect(gpuHarness.commandLine.hasSwitch('max-active-webgl-contexts')).toBe(false)
})

it('keeps hardware GPU features on Linux when ORCA_DISABLE_GPU=0 opts back in', () => {
  Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' })
  process.env.ORCA_DISABLE_GPU = '0'

  enableMainProcessGpuFeatures()

  expect(gpuHarness.disableHardwareAcceleration).not.toHaveBeenCalled()
  expect(gpuHarness.commandLine.hasSwitch('disable-gpu')).toBe(false)
  expect(gpuHarness.commandLine.getSwitchValue('max-active-webgl-contexts')).toBe('128')
})

it('honors ORCA_DISABLE_GPU=1 on non-Linux platforms', () => {
  Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
  process.env.ORCA_DISABLE_GPU = '1'

  enableMainProcessGpuFeatures()

  expect(gpuHarness.disableHardwareAcceleration).toHaveBeenCalledTimes(1)
  expect(gpuHarness.commandLine.hasSwitch('disable-gpu')).toBe(true)
})

it('keeps hardware GPU features on macOS by default', () => {
  Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
  delete process.env.ORCA_DISABLE_GPU

  enableMainProcessGpuFeatures()

  expect(gpuHarness.disableHardwareAcceleration).not.toHaveBeenCalled()
  expect(gpuHarness.commandLine.getSwitchValue('max-active-webgl-contexts')).toBe('128')
})
