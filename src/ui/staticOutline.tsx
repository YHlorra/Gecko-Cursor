import type {JSX} from 'preact';

// The icon markup comes exclusively from the installed Kubai package at build time.
export function staticOutline(name: string, html: string) {
  const body = {__html: html};
  return function Icon({size = 24, className = '', ...props}: JSX.SVGAttributes<SVGSVGElement> & {size?: number}) {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
                overflow="visible" aria-hidden="true" {...props}
                className={'kubai-icon kubai-line kubai-icon-' + name + ' ' + className}
                dangerouslySetInnerHTML={body}/>;
  };
}
