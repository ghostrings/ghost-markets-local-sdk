/** Fault injection ONLY for the isolated first genesis transaction. This is
 * not a transport retry strategy. Exactly one RPC send is forwarded. The
 * original response is deliberately not returned to the execution driver. */
export function discardOneSendAcknowledgement(localRpc){
 if(typeof localRpc!=='function')throw Error('Local RPC required');
 let attempts=0,discarded=false;
 return Object.freeze({async rpc(method,params){
  if(method!=='sendTransaction')return localRpc(method,params);
  if(attempts!==0)throw Error('GHOST V48 uncertain send: no retry');
  attempts++;
  await localRpc(method,params);
  discarded=true;
  throw Error('GHOST V48 test: RPC acknowledgement deliberately discarded');
 },state(){return Object.freeze({attempts,discarded});}});
}
