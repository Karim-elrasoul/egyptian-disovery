import type { MetadataRoute } from "next";

function productionOrigin(){const configured=process.env.NEXT_PUBLIC_SITE_URL;const vercelDomain=process.env.VERCEL_ENV==="production"?process.env.VERCEL_PROJECT_PRODUCTION_URL:undefined;const value=configured??(vercelDomain?`https://${vercelDomain}`:undefined);if(!value)return null;try{const url=new URL(value);return url.protocol==="https:"?url.origin:null}catch{return null}}

export default function robots():MetadataRoute.Robots{
  const origin=productionOrigin();
  if(!origin)return {rules:{userAgent:"*",disallow:"/"}};
  return {rules:{userAgent:"*",allow:"/",disallow:["/account","/admin","/api","/store/cart"]},sitemap:`${origin}/sitemap.xml`,host:origin};
}
