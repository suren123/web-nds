import {hashFile} from './sha256.mjs?v=0.0.1-pwa20';
onmessage=async({data})=>{try{postMessage({hash:await hashFile(data.file,progress=>postMessage({progress}))});}catch(error){postMessage({error:error.message});}};
