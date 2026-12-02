import {getWallets} from '@wallet-standard/app';
import {approvePrivateV4Step} from './execution-wallet.ts';
import {isLocalV1Wallet,localAccounts,connectLocalV1Wallet,signFixedWalletReview} from './v48-extension-core.mjs';
// Only the isolated loopback acceptance page loads this bundle.
if(location.protocol!=='http:'||location.hostname!=='127.0.0.1')throw Error('Local acceptance origin required');
const registry=getWallets();
const api=Object.freeze({list:()=>registry.get().filter(isLocalV1Wallet),onChange:(fn:()=>void)=>{registry.on('register',fn);registry.on('unregister',fn);},connect:connectLocalV1Wallet,accounts:localAccounts,sign:(args:Parameters<typeof signFixedWalletReview>[0])=>signFixedWalletReview({...args,approvePrivateV4Step})});
Object.defineProperty(window,'ghostV48LocalWallet',{value:api,writable:false,configurable:false});
window.dispatchEvent(new Event('ghost-v48-wallet-ready'));
