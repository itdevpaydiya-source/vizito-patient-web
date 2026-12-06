import {useState} from 'react';
import {MapPin,ChevronDown} from 'lucide-react';
import {useSearchArea} from '../../../services/location';
import ServiceLocationDialog from './ServiceLocationDialog';
export default function LocationBar({purpose='find providers near you',compact=false}:{purpose?:string;compact?:boolean}){const area=useSearchArea(),[open,setOpen]=useState(false);return <div className={`sl-bar ${compact?'sl-bar-compact':''}`} aria-label="Service location"><button type="button" className="sl-chip" aria-label="Change service location" onClick={()=>setOpen(true)}><MapPin/><span>{area?.label||'Set your location'}</span><ChevronDown/></button>{!area&&<small>{`Choose an area to ${purpose}.`}</small>}{open&&<ServiceLocationDialog onClose={()=>setOpen(false)}/>}</div>;}
