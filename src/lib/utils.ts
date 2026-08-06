export const cn=(...v:(string|false|null|undefined)[])=>v.filter(Boolean).join(' ')
export const money=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n)
export const date=(v:string)=>new Intl.DateTimeFormat('en-US',{dateStyle:'medium'}).format(new Date(v))
export const clamp=(n:number,min=0,max=100)=>Math.min(max,Math.max(min,n))
