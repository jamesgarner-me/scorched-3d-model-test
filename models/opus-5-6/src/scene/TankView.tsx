import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import type { Game } from '../game/Game';
import { BARREL_LENGTH, PIVOT_HEIGHT } from '../sim/ballistics';
import type { Match } from '../sim/match';
import { DEG } from '../sim/vec';
import { patch, type HazeUniforms } from './haze';

export const TEAM = ['#3d8bff', '#ff4a36'];

export function TankView({ game, match, id, haze }: { game: Game; match: Match; id: 0 | 1; haze: HazeUniforms }) {
  const tank = match.tanks[id];
  const { ground, frame } = tank.body;
  const quaternion = useMemo(() => {
    const e = frame.east, u = frame.up, n = frame.north;
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(e.x, e.y, e.z), new Vector3(u.x, u.y, u.z), new Vector3(-n.x, -n.y, -n.z)));
  }, [frame]);
  const mats = useMemo(() => {
    const make = (color: string, roughness: number, metalness: number) => {
      const m = new MeshStandardMaterial({ color, roughness, metalness });
      patch(m, haze, 'tank');
      return m;
    };
    return { paint: make(id === 0 ? '#2466cc' : '#c4301f', 0.5, 0.15), dark: make('#23272c', 0.8, 0.2), steel: make('#828b94', 0.4, 0.45), light: make('#e9edf2', 0.6, 0) };
  }, [haze, id]);
  const heading = useRef(tank.bearing);
  const turret = useRef<Group>(null);
  const gun = useRef<Group>(null);
  const barrel = useRef<Group>(null);
  const marker = useRef<Mesh>(null);
  const recoil = useRef(0);
  const wrecked = useRef(false);

  useEffect(() => game.onEvent((e) => {
    if (e.type === 'fire' && e.tank === id) recoil.current = 1;
    if (e.type === 'destroyed' && e.tank === id) {
      wrecked.current = true;
      for (const m of Object.values(mats)) m.color.lerp(new Color('#0d0b0a'), 0.88);
    }
  }), [game, id, mats]);

  useFrame((state, dt) => {
    const g = game.gameDt(dt);
    recoil.current *= Math.exp(-g * 5);
    turret.current!.rotation.y = -tank.bearing * DEG;
    gun.current!.rotation.x = wrecked.current ? -0.25 : tank.elevation * DEG;
    turret.current!.rotation.z = wrecked.current ? 0.22 : 0;
    barrel.current!.position.z = recoil.current * 0.55;
    const m = marker.current!;
    const away = state.camera.position.distanceTo(m.getWorldPosition(new Vector3()));
    m.visible = !wrecked.current && match.phase !== 'intro' && away > 26;
    // Hold a roughly constant size on screen so tanks can be found from orbit.
    const s = Math.max(0.5, away * 0.02);
    m.scale.setScalar(s);
    m.position.y = 3.6 + s * 1.5 + Math.sin(match.time * 2.5) * 0.15 * s;
    m.rotation.y = match.time * 1.5;
  });

  const { paint, dark, steel, light } = mats;
  const box = (key: string, p: [number, number, number], s: [number, number, number], m: MeshStandardMaterial, rx = 0) => (
    <mesh key={key} position={p} rotation-x={rx} material={m} castShadow receiveShadow><boxGeometry args={s} /></mesh>
  );
  return (
    <group position={[ground.x, ground.y, ground.z]} quaternion={quaternion}>
      <group rotation-y={-heading.current * DEG}>
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.92, 0.36, 0]}>
            {box('track', [0, 0.02, 0], [0.5, 0.52, 2.5], dark)}
            {box('front', [0, 0.1, -1.36], [0.48, 0.42, 0.42], dark, 0.6)}
            {box('back', [0, 0.1, 1.36], [0.48, 0.42, 0.42], dark, -0.6)}
            {box('guard', [0, 0.36, 0], [0.62, 0.09, 2.9], paint)}
            {[-0.95, -0.32, 0.32, 0.95].map((z) => (
              <mesh key={z} position={[s * 0.2, -0.06, z]} rotation-z={Math.PI / 2} material={steel} castShadow>
                <cylinderGeometry args={[0.21, 0.21, 0.16, 14]} />
              </mesh>
            ))}
          </group>
        ))}
        {box('hull', [0, 0.62, 0.08], [1.4, 0.5, 2.5], paint)}
        {box('glacis', [0, 0.62, -1.2], [1.38, 0.42, 0.62], paint, 0.62)}
        {box('stripe', [0, 0.885, 0.95], [0.5, 0.03, 0.75], light)}
        {box('exhaust', [0.42, 0.72, 1.42], [0.26, 0.2, 0.3], dark)}
        {box('exhaust2', [-0.42, 0.72, 1.42], [0.26, 0.2, 0.3], dark)}
      </group>
      <group ref={turret}>
        <mesh position={[0, 1.02, 0]} material={dark} castShadow><cylinderGeometry args={[0.66, 0.72, 0.16, 24]} /></mesh>
        <mesh position={[0, 1.32, 0.08]} material={paint} castShadow receiveShadow><cylinderGeometry args={[0.52, 0.76, 0.5, 8]} /></mesh>
        {box('bustle', [0, 1.32, 0.78], [0.86, 0.36, 0.55], paint)}
        <mesh position={[0.2, 1.62, 0.2]} material={dark} castShadow><cylinderGeometry args={[0.22, 0.24, 0.12, 14]} /></mesh>
        <mesh position={[-0.32, 2.05, 0.85]} material={dark}><cylinderGeometry args={[0.012, 0.02, 1.2, 5]} /></mesh>
        <group ref={gun} position={[0, PIVOT_HEIGHT, 0]}>
          <group ref={barrel}>
            <mesh position={[0, 0, -0.45]} material={dark} castShadow><boxGeometry args={[0.42, 0.36, 0.5]} /></mesh>
            <mesh position={[0, 0, -BARREL_LENGTH / 2 - 0.15]} rotation-x={Math.PI / 2} material={steel} castShadow>
              <cylinderGeometry args={[0.13, 0.1, BARREL_LENGTH - 0.3, 14]} />
            </mesh>
            <mesh position={[0, 0, -BARREL_LENGTH + 0.12]} rotation-x={Math.PI / 2} material={dark} castShadow>
              <cylinderGeometry args={[0.17, 0.17, 0.34, 14]} />
            </mesh>
          </group>
        </group>
      </group>
      <Marker ref={marker} color={TEAM[id]} />
    </group>
  );
}

function Marker({ ref, color }: { ref: React.Ref<Mesh>; color: string }) {
  const material = useMemo(() => new MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false }), [color]);
  return <mesh ref={ref} material={material} rotation-x={Math.PI} renderOrder={4}><coneGeometry args={[0.6, 1.1, 4]} /></mesh>;
}
