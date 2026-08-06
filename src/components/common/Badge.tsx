import type {Label} from '../../types'; import {cn} from '../../lib/utils'
const styles:Record<string,string>={genuine:'badge green',suspicious:'badge amber',likely_fake:'badge red',approved:'badge green',pending:'badge blue',flagged:'badge amber',rejected:'badge red'}
export function Badge({value}:{value:string|null|undefined}){if(!value)return null;return <span className={cn('badge',styles[value]||'slate')}>{value.replaceAll('_',' ')}</span>}
export const ClassificationBadge=({label}:{label:Label|null})=><Badge value={label}/>
