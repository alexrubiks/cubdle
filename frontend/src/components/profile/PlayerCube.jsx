import { colorOf } from '../../utils/profile';

/** Avatar d'un joueur : une face de cube 3×3. `onPaint(i)` rend les cases cliquables. */
export default function PlayerCube({ cube, size, className = '', onPaint }) {
  return (
    <div
      className={`relative shrink-0 bg-black ${className}`}
      style={{ width: size, height: size, borderRadius: '17%' }}
      aria-hidden={onPaint ? undefined : true}
    >
      {/* inset et pas padding : ses % suivent la taille du cube, pas celle du parent */}
      <div className="absolute inset-[7%] grid grid-cols-3 grid-rows-3 gap-[6%]">
      {cube.map((key, i) => {
        const { hex, name } = colorOf(key);
        const style = { background: hex, borderRadius: '20%' };
        return onPaint ? (
          <button key={i} type="button" onClick={() => onPaint(i)} aria-label={`Case ${i + 1} : ${name}`} style={style} />
        ) : (
          <span key={i} style={style} />
        );
      })}
      </div>
    </div>
  );
}
