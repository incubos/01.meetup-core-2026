+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x20
+0x10: stp x29, x30, [sp, #0x10]
+0x14: ldr w8, #+0x84
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x70
+0x24: cmp w1, #0x2a
+0x28: b.eq #+0x4c
+0x2c: add w10, w1, w1, lsl #1
+0x30: add w0, w10, #1
+0x34: ldp x29, x30, [sp, #0x10]
+0x38: add sp, sp, #0x20
+0x3c: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x40: cmp sp, x8
+0x44: b.hi #+0x64
+0x48: ret 
+0x4c: mov w29, w1
+0x50: mov w1, #-0xbb
+0x54: bl #<outside>  ; ImmutableOopMap {}
    ;*if_icmpne {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.AsmGuard::score@3 (line 17)
    ;   {runtime_call UncommonTrapBlob}
+0x58: nop  ;   {post_call_nop}
+0x5c: movk xzr, #0x150
+0x60: movk xzr, #0
+0x64: adr x8, #+0x3c  ;   {internal_word}
+0x68: str x8, [x28, #0x4c0]
+0x6c: b #<outside>  ;   {runtime_call SafepointBlob}
+0x70: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x74: movk x8, #0x180d, lsl #16
+0x78: movk x8, #1, lsl #32
+0x7c: blr x8
+0x80: b #+0x24
+0x84: udf #0  ;   {entry_guard}
