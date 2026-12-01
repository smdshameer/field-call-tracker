import fs from "node:fs";
function ed(f,pairs){let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");for(const [a,b] of pairs){if(s.split(a).length!==2)throw new Error(f+": "+a.slice(0,70)+" x"+(s.split(a).length-1));s=s.replace(a,()=>b)}fs.writeFileSync(f,crlf?s.replace(/\n/g,"\r\n"):s)}
ed("server/settingsStore.js",[
 ["engineersCanReport: true, engineersOtherDistricts: false }","engineersCanReport: true, engineersCanEdit: true, engineersOtherDistricts: false }"],
 ["engineersCanReport: bool, engineersOtherDistricts: bool }","engineersCanReport: bool, engineersCanEdit: bool, engineersOtherDistricts: bool }"]]);
ed("js/appSettings.js",[
 ["engineersCanReport: true, engineersOtherDistricts: false }","engineersCanReport: true, engineersCanEdit: true, engineersOtherDistricts: false }"],
 ["    canReport() {","    canEdit() { return this.isHead() || !!this.values.contacts.engineersCanEdit; }\n    canReport() {"]]);
ed("js/admin/adminViews.js",[
 ["'contacts.engineersCanReport': 'Engineers can report'","'contacts.engineersCanReport': 'Engineers can report', 'contacts.engineersCanEdit': 'Engineers can add or edit HM and AI numbers'"],
 ["engineersCanReport: g('setReport').checked, engineersOtherDistricts","engineersCanReport: g('setReport').checked, engineersCanEdit: g('setEdit').checked, engineersOtherDistricts"],
 ["          row('Engineers can report wrong numbers and locations',","          row('Engineers can add or edit HM and AI numbers', 'Engineers save HM and AI numbers of their own district directly. Every change is kept with who made it and when; you can see it in the corrections download.', sw('setEdit', v.contacts.engineersCanEdit)) +\n          row('Engineers can report wrong numbers and locations',"]]);
ed("server/hm.js",[
 ['      if (session.role !== "REPORTING_HEAD") return J({ success: false, error: "Forbidden" }, 403);\n      const b = await request.json();',
  '      const isHead = session.role === "REPORTING_HEAD";\n      if (!isHead && !(await getSettings(env)).values.contacts.engineersCanEdit) return J({ success: false, error: "Only the Reporting Head can change numbers" }, 403);\n      const b = await request.json();'],
 ['      const udise = String(b.udise || "");\n      if (!hit || !/^\d{11}$/.test(udise)) return J({ success: false, error: "Bad request" }, 400);',
  '      const udise = String(b.udise || "");\n      if (!hit || !/^\d{11}$/.test(udise)) return J({ success: false, error: "Bad request" }, 400);\n      if (!isHead) { const own = pickDistrict(index, session.district); if (!own || own.district !== hit.district) return J({ success: false, error: "You can change numbers of your own district only" }, 403); }']]);
ed("server/ai.js",[
 ['        if (!isHead) return J({ success: false, error: "Forbidden" }, 403);\n        const b = await request.json();\n        const index = (await env.CALLS_KV.get("ai_dir:index", { type: "json" })) || [];\n        const hit = pickDistrict(index, b.district);\n        if (!hit || !b.id || !b.hub) return J({ success: false, error: "Bad request" }, 400);',
  '        if (!isHead && !(await getSettings(env)).values.contacts.engineersCanEdit) return J({ success: false, error: "Only the Reporting Head can change numbers" }, 403);\n        const b = await request.json();\n        const index = (await env.CALLS_KV.get("ai_dir:index", { type: "json" })) || [];\n        const hit = pickDistrict(index, b.district);\n        if (!hit || !b.id || !b.hub) return J({ success: false, error: "Bad request" }, 400);\n        if (!isHead) { const own = pickDistrict(index, session.district); if (!own || own.district !== hit.district) return J({ success: false, error: "You can change numbers of your own district only" }, 403); }']]);
