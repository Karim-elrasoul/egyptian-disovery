"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
type Entry={id:string;trip_id:string;participant_count:number;status:string;created_at:string;slug:string|null;name_en:string|null;name_ar:string|null};
export function Waitlist({rows,ar}:{rows:Entry[];ar:boolean}){const router=useRouter();const [busy,setBusy]=useState<string|null>(null);async function cancel(id:string){setBusy(id);await createClient().rpc("customer_cancel_trip_waitlist",{p_waitlist_id:id});router.refresh();setBusy(null)}return <div className="saved-trip-list">{rows.map(row=><article className="saved-trip-row" key={row.id}><div>{row.slug?<Link href={`/trips/${row.slug}?lang=${ar?"ar":"en"}`}>{ar?row.name_ar??row.name_en:row.name_en??row.name_ar}</Link>:<b>{ar?"رحلة غير متاحة":"Trip no longer available"}</b>}<small>{ar?`${row.participant_count} مشارك · ${row.status}`:`${row.participant_count} participant(s) · ${row.status}`}</small></div>{(row.status==="waiting"||row.status==="notified")&&<button className="auth-link" type="button" disabled={busy===row.id} onClick={()=>void cancel(row.id)}>{ar?"إلغاء":"Cancel"}</button>}</article>)}{rows.length===0&&<p className="empty-account">{ar?"لا توجد طلبات انتظار.":"You are not on any trip waitlists."}</p>}</div>}
