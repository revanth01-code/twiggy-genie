export const languages = ["en-IN", "hi-IN", "te-IN"] as const;
export type Language = typeof languages[number];
export type Transcript = { text: string; language: Language; confidence?: number };
export type Session = { stop(): void; cancel(): void };
type Result = ArrayLike<{ transcript: string; confidence?: number }> & { isFinal?: boolean };
export type Recognizer = {
 lang: string; continuous: boolean; interimResults: boolean;
 onresult: (event: {results:ArrayLike<Result>})=>void;
 onerror: (event: {error:string})=>void;
 onend: ()=>void;
 start():void; stop():void; abort():void;
};
type Constructor = new()=>Recognizer;
export interface SpeechProvider {
 start(language:Language, events:{
   pending():void;
   final(value:Transcript):void;
   failed(reason:string, providerFailure?:boolean):void;
 }):Session;
}

export function browserSpeech(host:Window):SpeechProvider | undefined {
 const w=host as Window & {SpeechRecognition?:Constructor;webkitSpeechRecognition?:Constructor};
 const Recognition=w.SpeechRecognition??w.webkitSpeechRecognition;
 if(!Recognition)return;
 return {start(language,events){
 const engine=new Recognition();
 let active=true,stopping=false;
 let timer:ReturnType<typeof setTimeout>;
 const cancel=()=>{
   if(!active)return;
   active=false;
   clearTimeout(timer);
   try{engine.abort()}catch{/* Already ended. */}
 };
 const fail=(reason:string)=>{
   if(!active)return;
   cancel();
   events.failed(reason);
 };
 const stop=()=>{
   if(!active||stopping)return;
   stopping=true;
   clearTimeout(timer);
   events.pending();
   timer=setTimeout(()=>fail("Transcription timed out. Try again or type."),8000);
   try{engine.stop()}catch{fail("Could not finish dictation. Try again.")}
 };
 engine.lang=language;
 engine.continuous=false;
 engine.interimResults=false;
 engine.onresult=({results})=>{
   if(!active)return;
   const parts=Array.from(results);
   if(parts.some(part=>part.isFinal===false))return;
   const text=parts.map(p=>p[0]?.transcript??"").join(" ").trim();
   if(!text)return fail("No speech detected. Try again or type.");
   if(text.length>4000)return fail("Transcript too long. Record a shorter message.");
   const confidence=parts[0]?.[0]?.confidence;
   cancel();
   events.final({text,language,confidence});
 };
 engine.onerror=({error})=>fail(["not-allowed","service-not-allowed"].includes(error)
   ?"Microphone permission denied. Allow access in browser settings or type."
   :error==="language-not-supported"?"Language unavailable. Choose another or type."
   :error==="network"?"Speech service unavailable. Retry or type."
   :"Could not hear you. Check your microphone or type.");
 engine.onend=()=>fail("No speech detected. Try again or type.");
 timer=setTimeout(stop,30000);
 try{engine.start()}catch{fail("Microphone unavailable. Check permissions or type.")}
 return {stop,cancel};
 }};
}
