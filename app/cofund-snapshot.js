import {reconcileObservation} from '../tooling/cofund-observations.mjs';
// Convert a complete, validated store observation to Calculator input.
// A missing snapshot is distinct from a confirmed empty snapshot.
export function vouchersFromSnapshot(snapshot) {
  if (snapshot == null) return null;
  const checked = reconcileObservation(null,{...snapshot,complete:true});
  return checked.vouchers.flatMap((v,index)=>{
    if (v.availability === 'exhausted') return [];
    return [{id:index+1,campaignName:v.name,campaignDate:null,campaignStartAt:v.startAt,
      campaignEndAt:v.endAt,voucherName:v.name,discountAmount:Number(v.amount),currency:v.currency,quantity:0}];
  });
}
