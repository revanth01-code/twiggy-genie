import {afterEach,expect,it,vi} from "vitest";
import {browserSpeech,languages,type Recognizer} from "../app/speech";
function fixture(){
 vi.useFakeTimers();
 let engine:Recognizer;
 const abort=vi.fn(),stop=vi.fn();
 class Fake {
 start(){engine=this as unknown as Recognizer}
 abort=abort;
 stop=stop;
 }
 const provider=browserSpeech({webkitSpeechRecognition:Fake} as unknown as Window)!;
 const events={final:vi.fn(),failed:vi.fn(),pending:vi.fn()};
 return {provider,events,engine:()=>engine,abort,stop};
}
afterEach(()=>{vi.useRealTimers()});
it("leaves typing available without recognition",()=>expect(browserSpeech({} as Window)).toBeUndefined());
it.each(languages)("accepts a final transcript only once in %s",language=>{
 const {provider,events,engine,abort}=fixture();
 provider.start(language,events);
 expect(engine().lang).toBe(language);
 const text="दो ౨ no peanuts, ₹300, వద్దు";
 const results=[Object.assign([{transcript:text,confidence:0.21}],{isFinal:false})];
 engine().onresult({results});
 expect(events.final).not.toHaveBeenCalled();
 results[0]!.isFinal=true;
 engine().onresult({results});engine().onresult({results});engine().onend();
 expect(events.final).toHaveBeenCalledExactlyOnceWith({text,language,confidence:0.21});
 expect(abort).toHaveBeenCalledOnce();
 expect(events.failed).not.toHaveBeenCalled();
});
it("bounds listening and transcription, ignoring late callbacks",()=>{
 const {provider,events,engine,stop}=fixture();
 const session=provider.start("hi-IN",events);
 vi.advanceTimersByTime(30000);session.stop();
 expect(stop).toHaveBeenCalledOnce();
 vi.advanceTimersByTime(8000);
 engine().onresult({results:[[{transcript:"yes"}]]});
 expect(events.final).not.toHaveBeenCalled();
 expect(events.failed).toHaveBeenCalledOnce();
});
it.each(["not-allowed","network","language-not-supported"])("reports %s and permits cancellation after retry",error=>{
 const {provider,events,engine}=fixture();
 provider.start("te-IN",events);engine().onerror({error});engine().onend();
 expect(events.failed).toHaveBeenCalledOnce();
 provider.start("te-IN",events).cancel();
 engine().onresult({results:[[{transcript:"confirm"}]]});
 expect(events.final).not.toHaveBeenCalled();
});
it("rejects long results instead of cutting off late negation",()=>{
 const {provider,events,engine}=fixture();
 provider.start("en-IN",events);
 engine().onresult({results:[[{transcript:"x".repeat(4000)+" do not order"}]]});
 expect(events.failed).toHaveBeenCalledOnce();
 expect(events.final).not.toHaveBeenCalled();
});
