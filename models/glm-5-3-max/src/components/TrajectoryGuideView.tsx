import { useMemo } from 'react'
import { Line } from '@react-three/drei'
import { useStore } from '../state/store'
import { runtime } from '../state/runtime'
import { simulate, guidePoints, shotFromAim } from '../game/physics'
import { speedBounds } from '../game/controller'
import { tuning } from '../game/tuning'

/**
 * The translucent trajectory guide: the first ~25% of the arc from the
 * cannon, never the landing point. Reflects the last shot's power until the
 * player starts charging.
 */
export function TrajectoryGuideView() {
  const phase = useStore((s) => s.phase)
  const mode = useStore((s) => s.mode)
  const turn = useStore((s) => s.turn)
  const aim = useStore((s) => s.aim)
  const power = useStore((s) => s.power)
  const charging = useStore((s) => s.charging)
  const lastPower = useStore((s) => s.tanks.blue.lastPower)
  const wind = useStore((s) => s.wind)
  const planetVersion = useStore((s) => s.planetVersion)

  const visible =
    mode === 'play' && turn === 'blue' && (phase === 'aiming' || phase === 'charging')

  const points = useMemo(() => {
    if (!visible || !runtime.planet) return []
    const planet = runtime.planet
    const tank = useStore.getState().tanks.blue
    const guidePower = charging ? power : lastPower
    const bounds = speedBounds()
    const params = shotFromAim(
      tank.pos,
      tank.basis,
      aim.bearing,
      aim.elevation,
      guidePower,
      bounds.min,
      bounds.max,
    )
    const world = {
      planet,
      gravity:
        useStore.getState().presetId === 'earth'
          ? tuning.get('gravityEarth')
          : tuning.get('gravityMars'),
      wind,
      tanks: [],
      dt: 1 / tuning.get('simDt'),
      maxTime: tuning.get('maxFlightTime'),
      escapeFactor: tuning.get('escapeFactor'),
    }
    const result = simulate(params, world)
    const flat = guidePoints(result, tuning.get('guideFraction'), Math.round(tuning.get('guidePoints')))
    const pts: [number, number, number][] = []
    for (let i = 0; i < flat.length; i += 3) {
      pts.push([flat[i], flat[i + 1], flat[i + 2]])
    }
    return pts
    // Wind, aim, power and planet changes all refresh the guide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, aim.bearing, aim.elevation, power, charging, lastPower, wind, planetVersion])

  if (!visible || points.length < 2) return null
  return (
    <Line
      points={points}
      color="#ffe9a0"
      lineWidth={2.2}
      transparent
      opacity={tuning.get('guideOpacity')}
      dashed
      dashSize={0.9}
      gapSize={0.55}
    />
  )
}
