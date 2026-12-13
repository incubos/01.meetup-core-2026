+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0xa8
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x94
+0x24: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x74
+0x28: cbz w10, #+0x3c
+0x2c: cbz w10, #+0x58
+0x30: sub w12, w10, #1
+0x34: cmp w12, w10
+0x38: b.hs #+0x58
+0x3c: mov x0, xzr
+0x40: ldp x29, x30, [sp, #0x20]
+0x44: add sp, sp, #0x30
+0x48: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x4c: cmp sp, x8
+0x50: b.hi #+0x88
+0x54: ret 
+0x58: mov x29, x1
+0x5c: str w10, [sp, #4]
+0x60: mov w1, #-0x92
+0x64: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::scoreStatic@15 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x68: nop  ;   {post_call_nop}
+0x6c: movk xzr, #0x160
+0x70: movk xzr, #0
+0x74: mov w1, #-0xa
+0x78: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.jit.Scoring::scoreStatic@5 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x7c: nop  ;   {post_call_nop}
+0x80: movk xzr, #0x174
+0x84: movk xzr, #0x100
+0x88: adr x8, #+0x48  ;   {internal_word}
+0x8c: str x8, [x28, #0x4c0]
+0x90: b #<outside>  ;   {runtime_call SafepointBlob}
+0x94: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x98: movk x8, #0x1bd4, lsl #16
+0x9c: movk x8, #1, lsl #32
+0xa0: blr x8
+0xa4: b #+0x24
+0xa8: udf #1  ;   {entry_guard}
+0xac: udf #0
