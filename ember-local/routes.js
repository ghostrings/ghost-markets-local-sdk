'use strict';
// Opt-in local Ember route adapter. No legacy/mainnet fallback, arbitrary
// redirect target, user-provided RPC, or access to the private SDK custody.
(function(g){
 function parse(href){
  const u=new URL(href);
  if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.search||u.hash)throw Error('Local route required');
  const m=/^\/([A-Za-z0-9_-]{32})\/(?:(create|token))?$/.exec(u.pathname);
  if(!m)throw Error('Unknown local route');
  return Object.freeze({origin:u.origin,base:'/'+m[1]+'/',page:m[2]||'create'});
 }
 function path(ctx,page){if(!['create','token'].includes(page)||!/^\/[A-Za-z0-9_-]{32}\/$/.test(ctx?.base))throw Error('Invalid local page');return ctx.base+page;}
 function endpoint(ctx,page,action){if(!['create','token'].includes(page)||!/^\/[A-Za-z0-9_-]{32}\/$/.test(ctx?.base))throw Error('Invalid local session');const actions=page==='create'?{state:'state',create:'start',decision:'decision'}:{state:'state',buy:'buy',decision:'decision'};if(!Object.hasOwn(actions,action))throw Error('Invalid local action');return ctx.base+page+'/'+actions[action];}
 g.ghostV48Routes=Object.freeze({parse,path,endpoint});
})(globalThis);
