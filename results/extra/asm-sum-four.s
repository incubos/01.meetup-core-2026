+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1f0
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1dc
+0x24: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x1bc
+0x28: cbz w10, #+0x17c
+0x2c: sxtw x11, w10
+0x30: add x12, x11, #3
+0x34: and x12, x12, #0xfffffffffffffffc
+0x38: sxtw x12, w12
+0x3c: sub x13, x12, #4
+0x40: sub x14, x12, #1
+0x44: sub x15, x12, #3
+0x48: sub x12, x12, #2
+0x4c: cmp x13, x11
+0x50: b.hs #+0x184
+0x54: cmp w10, #1
+0x58: b.ls #+0x184
+0x5c: cmp x15, x11
+0x60: b.hs #+0x184
+0x64: cmp w10, #2
+0x68: b.ls #+0x184
+0x6c: cmp x12, x11
+0x70: b.hs #+0x184
+0x74: cmp w10, #3
+0x78: b.ls #+0x184
+0x7c: cmp x14, x11
+0x80: b.hs #+0x184
+0x84: mov w8, #0x7ffffffc
+0x88: cmp w10, w8
+0x8c: b.gt #+0x1a0
+0x90: ldp x5, x7, [x1, #0x10]
+0x94: sub w17, w10, #4
+0x98: ldr x19, [x1, #0x20]
+0x9c: mov w2, #4
+0xa0: ldr x20, [x1, #0x28]
+0xa4: cmp w17, #4
+0xa8: b.le #+0x128
+0xac: mov w0, #0x1f40
+0xb0: sub w11, w10, w2
+0xb4: cmp w17, w2
+0xb8: sub w12, w11, #4
+0xbc: csel w12, wzr, w12, lt
+0xc0: mov w8, #0x1f40
+0xc4: cmp w12, w8
+0xc8: csel w12, w0, w12, hi
+0xcc: add w6, w12, w2
+0xd0: add x11, x1, w2, sxtw #3
+0xd4: ldr x15, [x11, #0x28]
+0xd8: ldr x12, [x11, #0x10]
+0xdc: ldp x13, x14, [x11, #0x18]
+0xe0: ldr x16, [x11, #0x48]
+0xe4: ldp x3, x4, [x11, #0x30]
+0xe8: add x15, x20, x15
+0xec: add x12, x5, x12
+0xf0: ldr x11, [x11, #0x40]
+0xf4: add x14, x19, x14
+0xf8: add x13, x7, x13
+0xfc: add w2, w2, #8
+0x100: add x20, x15, x16
+0x104: add x5, x12, x3
+0x108: add x19, x14, x11
+0x10c: add x7, x13, x4
+0x110: cmp w2, w6
+0x114: b.lt #+0xd0
+0x118: ldr x11, [x28, #0x30]  ; ImmutableOopMap {c_rarg1=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum4@61 (line 1025)
+0x11c: ldr wzr, [x11]  ;   {poll}
+0x120: cmp w2, w17
+0x124: b.lt #+0xb0
+0x128: cmp w2, w10
+0x12c: b.ge #+0x158
+0x130: add x11, x1, w2, sxtw #3
+0x134: ldp x13, x12, [x11, #0x20]
+0x138: ldp x11, x14, [x11, #0x10]
+0x13c: add w2, w2, #4
+0x140: add x20, x20, x12
+0x144: add x5, x5, x11
+0x148: add x7, x7, x14
+0x14c: add x19, x19, x13
+0x150: cmp w2, w10
+0x154: b.lt #+0x130
+0x158: add x10, x7, x5
+0x15c: add x10, x10, x19
+0x160: add x0, x20, x10
+0x164: ldp x29, x30, [sp, #0x20]
+0x168: add sp, sp, #0x30
+0x16c: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x170: cmp sp, x8
+0x174: b.hi #+0x1d0
+0x178: ret 
+0x17c: mov x0, xzr
+0x180: b #+0x164
+0x184: mov x29, x1
+0x188: str w10, [sp]
+0x18c: mov w1, #-0x92
+0x190: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum4@17 (line 1025)
    ;   {runtime_call UncommonTrapBlob}
+0x194: nop  ;   {post_call_nop}
+0x198: movk xzr, #0x28c
+0x19c: movk xzr, #0x100
+0x1a0: mov x29, x1
+0x1a4: str w10, [sp]
+0x1a8: mov w1, #-0x9a
+0x1ac: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sum4@17 (line 1025)
    ;   {runtime_call UncommonTrapBlob}
+0x1b0: nop  ;   {post_call_nop}
+0x1b4: movk xzr, #0x2a8
+0x1b8: movk xzr, #0x200
+0x1bc: mov w1, #-0xa
+0x1c0: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.CacheProbe::sum4@16 (line 1025)
    ;   {runtime_call UncommonTrapBlob}
+0x1c4: nop  ;   {post_call_nop}
+0x1c8: movk xzr, #0x2bc
+0x1cc: movk xzr, #0x300
+0x1d0: adr x8, #+0x16c  ;   {internal_word}
+0x1d4: str x8, [x28, #0x4c0]
+0x1d8: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1dc: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1e0: movk x8, #0x1dd4, lsl #16
+0x1e4: movk x8, #1, lsl #32
+0x1e8: blr x8
+0x1ec: b #+0x24
+0x1f0: udf #1  ;   {entry_guard}
+0x1f4: udf #0
