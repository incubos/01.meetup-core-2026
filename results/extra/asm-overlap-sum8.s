+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1ec
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1d8
+0x24: mov x14, x1
+0x28: str x2, [sp, #8]
+0x2c: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x1b8
+0x30: cbz w10, #+0x178
+0x34: sxtw x11, w10
+0x38: add x12, x11, #7
+0x3c: and x12, x12, #0xfffffffffffffff8
+0x40: mov x13, #-8
+0x44: add x12, x13, w12, sxtw
+0x48: cmp x12, x11
+0x4c: b.hs #+0x180
+0x50: mov w8, #0x7ffffff8
+0x54: cmp w10, w8
+0x58: b.gt #+0x19c
+0x5c: ldr x12, [x1, #0x10]
+0x60: sub w13, w10, #0x78
+0x64: mov w11, #8
+0x68: add x0, x12, x2
+0x6c: cmp w13, #8
+0x70: b.le #+0x140
+0x74: mov w12, #0xf400
+0x78: movk w12, #1, lsl #16
+0x7c: sub w16, w10, w11
+0x80: cmp w13, w11
+0x84: sub w15, w16, #0x78
+0x88: csel w15, wzr, w15, lt
+0x8c: mov w8, #0xf400
+0x90: movk w8, #1, lsl #16
+0x94: cmp w15, w8
+0x98: csel w15, w12, w15, hi
+0x9c: add w15, w15, w11
+0xa0: add x2, x14, w11, sxtw #3
+0xa4: ldr x16, [x2, #0x10]
+0xa8: ldr x17, [x2, #0x50]
+0xac: add x16, x0, x16
+0xb0: ldr x0, [x2, #0x90]
+0xb4: add x16, x16, x17
+0xb8: ldr x17, [x2, #0xd0]
+0xbc: add x16, x16, x0
+0xc0: ldr x0, [x2, #0x110]
+0xc4: add x16, x16, x17
+0xc8: ldr x17, [x2, #0x150]
+0xcc: add x16, x16, x0
+0xd0: ldr x0, [x2, #0x190]
+0xd4: add x16, x16, x17
+0xd8: ldr x17, [x2, #0x1d0]
+0xdc: add x16, x16, x0
+0xe0: ldr x0, [x2, #0x210]
+0xe4: add x16, x16, x17
+0xe8: ldr x1, [x2, #0x250]
+0xec: add x16, x16, x0
+0xf0: ldr x17, [x2, #0x290]
+0xf4: add x16, x16, x1
+0xf8: ldr x0, [x2, #0x2d0]
+0xfc: add x16, x16, x17
+0x100: ldr x1, [x2, #0x310]
+0x104: add x16, x16, x0
+0x108: ldr x17, [x2, #0x350]
+0x10c: add x16, x16, x1
+0x110: ldr x0, [x2, #0x390]
+0x114: add x16, x16, x17
+0x118: ldr x1, [x2, #0x3d0]
+0x11c: add x16, x16, x0
+0x120: add w11, w11, #0x80
+0x124: add x0, x16, x1
+0x128: cmp w11, w15
+0x12c: b.lt #+0xa0
+0x130: ldr x15, [x28, #0x30]  ; ImmutableOopMap {r14=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.OverlapProbe::sum8@17 (line 228)
+0x134: ldr wzr, [x15]  ;   {poll}
+0x138: cmp w11, w13
+0x13c: b.lt #+0x7c
+0x140: cmp w11, w10
+0x144: b.ge #+0x160
+0x148: add x12, x14, w11, sxtw #3
+0x14c: ldr x12, [x12, #0x10]
+0x150: add w11, w11, #8
+0x154: add x0, x0, x12
+0x158: cmp w11, w10
+0x15c: b.lt #+0x148
+0x160: ldp x29, x30, [sp, #0x20]
+0x164: add sp, sp, #0x30
+0x168: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x16c: cmp sp, x8
+0x170: b.hi #+0x1cc
+0x174: ret 
+0x178: mov x0, x2
+0x17c: b #+0x160
+0x180: mov w1, #-0x92
+0x184: mov x29, x14
+0x188: str w10, [sp]
+0x18c: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.OverlapProbe::sum8@5 (line 228)
    ;   {runtime_call UncommonTrapBlob}
+0x190: nop  ;   {post_call_nop}
+0x194: movk xzr, #0x288
+0x198: movk xzr, #0x100
+0x19c: mov w1, #-0x9a
+0x1a0: mov x29, x14
+0x1a4: str w10, [sp]
+0x1a8: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.OverlapProbe::sum8@5 (line 228)
    ;   {runtime_call UncommonTrapBlob}
+0x1ac: nop  ;   {post_call_nop}
+0x1b0: movk xzr, #0x2a4
+0x1b4: movk xzr, #0x200
+0x1b8: mov w1, #-0xa
+0x1bc: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.OverlapProbe::sum8@4 (line 228)
    ;   {runtime_call UncommonTrapBlob}
+0x1c0: nop  ;   {post_call_nop}
+0x1c4: movk xzr, #0x2b8
+0x1c8: movk xzr, #0x300
+0x1cc: adr x8, #+0x168  ;   {internal_word}
+0x1d0: str x8, [x28, #0x4c0]
+0x1d4: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1d8: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1dc: movk x8, #0x1bd4, lsl #16
+0x1e0: movk x8, #1, lsl #32
+0x1e4: blr x8
+0x1e8: b #+0x24
+0x1ec: udf #1  ;   {entry_guard}
