+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1bc
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1a8
+0x24: ldr w13, [x1, #0xc]  ; implicit exception: dispatches to +0x188
+0x28: cbz w13, #+0x148
+0x2c: sxtw x10, w13
+0x30: add x11, x10, #1
+0x34: and x11, x11, #0xfffffffffffffffe
+0x38: sxtw x11, w11
+0x3c: sub x12, x11, #2
+0x40: sub x11, x11, #1
+0x44: cmp x12, x10
+0x48: b.hs #+0x150
+0x4c: cmp w13, #1
+0x50: b.ls #+0x150
+0x54: cmp x11, x10
+0x58: b.hs #+0x150
+0x5c: mov w8, #0x7ffffffe
+0x60: cmp w13, w8
+0x64: b.gt #+0x16c
+0x68: sub w17, w13, #6
+0x6c: ldr x6, [x1, #0x10]
+0x70: mov w2, #2
+0x74: ldr x10, [x1, #0x18]
+0x78: cmp w17, #2
+0x7c: b.le #+0x108
+0x80: mov w0, #0x1f40
+0x84: sub w12, w13, w2
+0x88: cmp w17, w2
+0x8c: sub w12, w12, #6
+0x90: csel w12, wzr, w12, lt
+0x94: mov w8, #0x1f40
+0x98: cmp w12, w8
+0x9c: csel w12, w0, w12, hi
+0xa0: add w5, w12, w2
+0xa4: nop 
+0xa8: nop 
+0xac: nop 
+0xb0: add x11, x1, w2, sxtw #3
+0xb4: ldp x12, x14, [x11, #0x10]
+0xb8: ldp x15, x16, [x11, #0x20]
+0xbc: ldr x3, [x11, #0x30]
+0xc0: add x10, x10, x14
+0xc4: ldr x14, [x11, #0x38]
+0xc8: add x12, x6, x12
+0xcc: ldr x4, [x11, #0x48]
+0xd0: add x12, x12, x15
+0xd4: add x10, x10, x16
+0xd8: ldr x11, [x11, #0x40]
+0xdc: add x12, x12, x3
+0xe0: add x10, x10, x14
+0xe4: add w2, w2, #8
+0xe8: add x6, x12, x11
+0xec: add x10, x10, x4
+0xf0: cmp w2, w5
+0xf4: b.lt #+0xb0
+0xf8: ldr x11, [x28, #0x30]  ; ImmutableOopMap {c_rarg1=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum2@33 (line 1010)
+0xfc: ldr wzr, [x11]  ;   {poll}
+0x100: cmp w2, w17
+0x104: b.lt #+0x84
+0x108: cmp w2, w13
+0x10c: b.ge #+0x12c
+0x110: add x11, x1, w2, sxtw #3
+0x114: ldp x11, x12, [x11, #0x10]
+0x118: add w2, w2, #2
+0x11c: add x10, x10, x12
+0x120: add x6, x6, x11
+0x124: cmp w2, w13
+0x128: b.lt #+0x110
+0x12c: add x0, x10, x6
+0x130: ldp x29, x30, [sp, #0x20]
+0x134: add sp, sp, #0x30
+0x138: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x13c: cmp sp, x8
+0x140: b.hi #+0x19c
+0x144: ret 
+0x148: mov x0, xzr
+0x14c: b #+0x130
+0x150: mov x29, x1
+0x154: str w13, [sp]
+0x158: mov w1, #-0x92
+0x15c: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum2@11 (line 1010)
    ;   {runtime_call UncommonTrapBlob}
+0x160: nop  ;   {post_call_nop}
+0x164: movk xzr, #0x258
+0x168: movk xzr, #0x100
+0x16c: mov x29, x1
+0x170: str w13, [sp]
+0x174: mov w1, #-0x9a
+0x178: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum2@11 (line 1010)
    ;   {runtime_call UncommonTrapBlob}
+0x17c: nop  ;   {post_call_nop}
+0x180: movk xzr, #0x274
+0x184: movk xzr, #0x200
+0x188: mov w1, #-0xa
+0x18c: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.CacheProbe::sum2@10 (line 1010)
    ;   {runtime_call UncommonTrapBlob}
+0x190: nop  ;   {post_call_nop}
+0x194: movk xzr, #0x288
+0x198: movk xzr, #0x300
+0x19c: adr x8, #+0x138  ;   {internal_word}
+0x1a0: str x8, [x28, #0x4c0]
+0x1a4: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1a8: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1ac: movk x8, #0x1dd4, lsl #16
+0x1b0: movk x8, #1, lsl #32
+0x1b4: blr x8
+0x1b8: b #+0x24
+0x1bc: udf #1  ;   {entry_guard}
