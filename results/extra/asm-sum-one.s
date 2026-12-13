+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1ac
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x198
+0x24: mov x14, x1
+0x28: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x178
+0x2c: sub w12, w10, #1
+0x30: cbz w10, #+0x154
+0x34: cmp w12, w10
+0x38: b.hs #+0x15c
+0x3c: sub w13, w10, #0xf
+0x40: mov w11, #1
+0x44: ldr x0, [x1, #0x10]
+0x48: cmp w13, #1
+0x4c: b.le #+0x11c
+0x50: mov w12, #0x3e80
+0x54: sub w15, w10, w11
+0x58: cmp w13, w11
+0x5c: sub w16, w15, #0xf
+0x60: csel w16, wzr, w16, lt
+0x64: mov w8, #0x3e80
+0x68: cmp w16, w8
+0x6c: csel w16, w12, w16, hi
+0x70: add w15, w16, w11
+0x74: nop 
+0x78: nop 
+0x7c: nop 
+0x80: add x2, x14, w11, sxtw #3
+0x84: ldp x16, x17, [x2, #0x10]
+0x88: add x16, x0, x16
+0x8c: ldr x0, [x2, #0x20]
+0x90: add x16, x16, x17
+0x94: ldr x17, [x2, #0x28]
+0x98: add x16, x16, x0
+0x9c: ldr x0, [x2, #0x30]
+0xa0: add x16, x16, x17
+0xa4: ldr x17, [x2, #0x38]
+0xa8: add x16, x16, x0
+0xac: ldr x0, [x2, #0x40]
+0xb0: add x16, x16, x17
+0xb4: ldr x17, [x2, #0x48]
+0xb8: add x16, x16, x0
+0xbc: ldr x0, [x2, #0x50]
+0xc0: add x16, x16, x17
+0xc4: ldr x1, [x2, #0x58]
+0xc8: add x16, x16, x0
+0xcc: ldr x17, [x2, #0x60]
+0xd0: add x16, x16, x1
+0xd4: ldr x0, [x2, #0x68]
+0xd8: add x16, x16, x17
+0xdc: ldr x1, [x2, #0x70]
+0xe0: add x16, x16, x0
+0xe4: ldr x17, [x2, #0x78]
+0xe8: add x16, x16, x1
+0xec: ldr x0, [x2, #0x80]
+0xf0: add x16, x16, x17
+0xf4: ldr x1, [x2, #0x88]
+0xf8: add x16, x16, x0
+0xfc: add w11, w11, #0x10
+0x100: add x0, x16, x1
+0x104: cmp w11, w15
+0x108: b.lt #+0x80
+0x10c: ldr x15, [x28, #0x30]  ; ImmutableOopMap {r14=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum1@19 (line 956)
+0x110: ldr wzr, [x15]  ;   {poll}
+0x114: cmp w11, w13
+0x118: b.lt #+0x54
+0x11c: cmp w11, w10
+0x120: b.ge #+0x13c
+0x124: add x12, x14, w11, sxtw #3
+0x128: ldr x12, [x12, #0x10]
+0x12c: add w11, w11, #1
+0x130: add x0, x0, x12
+0x134: cmp w11, w10
+0x138: b.lt #+0x124
+0x13c: ldp x29, x30, [sp, #0x20]
+0x140: add sp, sp, #0x30
+0x144: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x148: cmp sp, x8
+0x14c: b.hi #+0x18c
+0x150: ret 
+0x154: mov x0, xzr
+0x158: b #+0x13c
+0x15c: mov w1, #-0x92
+0x160: mov x29, x14
+0x164: str w10, [sp]
+0x168: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum1@7 (line 956)
    ;   {runtime_call UncommonTrapBlob}
+0x16c: nop  ;   {post_call_nop}
+0x170: movk xzr, #0x264
+0x174: movk xzr, #0x100
+0x178: mov w1, #-0xa
+0x17c: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.CacheProbe::sum1@6 (line 956)
    ;   {runtime_call UncommonTrapBlob}
+0x180: nop  ;   {post_call_nop}
+0x184: movk xzr, #0x278
+0x188: movk xzr, #0x200
+0x18c: adr x8, #+0x144  ;   {internal_word}
+0x190: str x8, [x28, #0x4c0]
+0x194: b #<outside>  ;   {runtime_call SafepointBlob}
+0x198: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x19c: movk x8, #0x1dd4, lsl #16
+0x1a0: movk x8, #1, lsl #32
+0x1a4: blr x8
+0x1a8: b #+0x24
+0x1ac: udf #1  ;   {entry_guard}
