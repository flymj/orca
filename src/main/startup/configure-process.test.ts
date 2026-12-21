import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { enableMainProcessGpuFeatures, patchPackagedProcessPath } from './configure-process'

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
    disableHardwareAcceleration: gpuHarness.disableHardwareAcceleration,
    commandLine: gpuHarness.commandLine
  }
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

afterEach(() => {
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
