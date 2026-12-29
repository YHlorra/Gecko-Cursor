import logo from '../../gecko-cursor/brand/logo.webp';

export function BrandMark({size}: {size: number}) {
  return <img src={logo} alt="" width={size} height={size}/>;
}

export function Brand() {
  return <span className="brand"><BrandMark size={46}/>Gecko Cursor</span>;
}
