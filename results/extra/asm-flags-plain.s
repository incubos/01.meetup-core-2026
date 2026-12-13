+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0xbc
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0xa8
+0x24: ldr w10, [x1, #0x1c]
+0x28: add x11, x27, x10, lsl #3
+0x2c: ldr w12, [x11, #0xc]  ; implicit exception: dispatches to +0x88
+0x30: cbz w12, #+0x4c
+0x34: cbz w12, #+0x68
+0x38: sub w11, w12, #1
+0x3c: cmp w11, w12
+0x40: b.hs #+0x68
+0x44: ldrb w11, [x1, #0x18]
+0x48: cbnz w11, #+0x68
+0x4c: mov x0, xzr
+0x50: ldp x29, x30, [sp, #0x20]
+0x54: add sp, sp, #0x30
+0x58: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x5c: cmp sp, x8
+0x60: b.hi #+0x9c
+0x64: ret 
+0x68: mov x29, x1
+0x6c: str w10, [sp]
+0x70: str w12, [sp, #8]
+0x74: mov w1, #-0x92
+0x78: bl #<outside>  ; ImmutableOopMap {rfp=Oop [0]=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.FlagsBench::plainField@18 (line 78)
    ;   {runtime_call UncommonTrapBlob}
+0x7c: nop  ;   {post_call_nop}
+0x80: movk xzr, #0x194
+0x84: movk xzr, #0
+0x88: mov w1, #-0xa
+0x8c: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.jit.FlagsBench::plainField@8 (line 78)
    ;   {runtime_call UncommonTrapBlob}
+0x90: nop  ;   {post_call_nop}
+0x94: movk xzr, #0x1a8
+0x98: movk xzr, #0x100
+0x9c: adr x8, #+0x58  ;   {internal_word}
+0xa0: str x8, [x28, #0x4c0]
+0xa4: b #<outside>  ;   {runtime_call SafepointBlob}
+0xa8: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0xac: movk x8, #0x1b54, lsl #16
+0xb0: movk x8, #1, lsl #32
+0xb4: blr x8
+0xb8: b #+0x24
+0xbc: udf #1  ;   {entry_guard}
