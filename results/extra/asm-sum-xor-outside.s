+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1fc
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1e8
+0x24: mov x14, x1
+0x28: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x1c8
+0x2c: cbz w10, #+0x180
+0x30: sxtw x11, w10
+0x34: add x12, x11, #1
+0x38: and x12, x12, #0xfffffffffffffffe
+0x3c: sxtw x12, w12
+0x40: mov x15, #0x6430  ;   {oop(a 'java/lang/Class'{0x0000007080566430} = 'meetup/cpu/CacheProbe')}
+0x44: movk x15, #0x8056, lsl #16
+0x48: movk x15, #0x70, lsl #32
+0x4c: sub x13, x12, #2
+0x50: sub x12, x12, #1
+0x54: ldr x2, [x15, #0x78]
+0x58: cmp x13, x11
+0x5c: b.hs #+0x188
+0x60: cmp w10, #1
+0x64: b.ls #+0x188
+0x68: cmp x12, x11
+0x6c: b.hs #+0x188
+0x70: mov w8, #0x7ffffffe
+0x74: cmp w10, w8
+0x78: b.gt #+0x1a8
+0x7c: ldp x12, x15, [x1, #0x10]
+0x80: eor x12, x12, x2
+0x84: eor x15, x15, x2
+0x88: sub w13, w10, #6
+0x8c: mov w11, #2
+0x90: add x0, x15, x12
+0x94: cmp w13, #2
+0x98: b.le #+0x13c
+0x9c: mov w12, #0x1f40
+0xa0: sub w16, w10, w11
+0xa4: cmp w13, w11
+0xa8: sub w15, w16, #6
+0xac: csel w15, wzr, w15, lt
+0xb0: mov w8, #0x1f40
+0xb4: cmp w15, w8
+0xb8: csel w15, w12, w15, hi
+0xbc: add w15, w15, w11
+0xc0: add x16, x14, w11, sxtw #3
+0xc4: ldr x17, [x16, #0x10]
+0xc8: eor x17, x17, x2
+0xcc: ldp x1, x3, [x16, #0x18]
+0xd0: add x17, x0, x17
+0xd4: eor x1, x1, x2
+0xd8: ldr x0, [x16, #0x28]
+0xdc: add x17, x17, x1
+0xe0: eor x3, x3, x2
+0xe4: ldr x1, [x16, #0x30]
+0xe8: eor x0, x0, x2
+0xec: add x17, x17, x3
+0xf0: ldr x4, [x16, #0x38]
+0xf4: add x17, x17, x0
+0xf8: eor x1, x1, x2
+0xfc: ldr x0, [x16, #0x40]
+0x100: eor x3, x4, x2
+0x104: add x17, x17, x1
+0x108: ldr x16, [x16, #0x48]
+0x10c: eor x0, x0, x2
+0x110: add x17, x17, x3
+0x114: eor x16, x16, x2
+0x118: add x17, x17, x0
+0x11c: add w11, w11, #8
+0x120: add x0, x17, x16
+0x124: cmp w11, w15
+0x128: b.lt #+0xc0
+0x12c: ldr x15, [x28, #0x30]  ; ImmutableOopMap {r14=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumXorOutside@39 (line 943)
+0x130: ldr wzr, [x15]  ;   {poll}
+0x134: cmp w11, w13
+0x138: b.lt #+0xa0
+0x13c: cmp w11, w10
+0x140: b.ge #+0x168
+0x144: add x12, x14, w11, sxtw #3
+0x148: ldp x13, x12, [x12, #0x10]
+0x14c: eor x13, x13, x2
+0x150: add x13, x13, x0
+0x154: eor x12, x12, x2
+0x158: add w11, w11, #2
+0x15c: add x0, x12, x13
+0x160: cmp w11, w10
+0x164: b.lt #+0x144
+0x168: ldp x29, x30, [sp, #0x20]
+0x16c: add sp, sp, #0x30
+0x170: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x174: cmp sp, x8
+0x178: b.hi #+0x1dc
+0x17c: ret 
+0x180: mov x0, xzr
+0x184: b #+0x168
+0x188: mov w1, #-0x92
+0x18c: mov x29, x14
+0x190: str x2, [sp]
+0x194: str w10, [sp, #8]
+0x198: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumXorOutside@13 (line 943)
    ;   {runtime_call UncommonTrapBlob}
+0x19c: nop  ;   {post_call_nop}
+0x1a0: movk xzr, #0x294
+0x1a4: movk xzr, #0x100
+0x1a8: mov w1, #-0x9a
+0x1ac: mov x29, x14
+0x1b0: str x2, [sp]
+0x1b4: str w10, [sp, #8]
+0x1b8: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumXorOutside@13 (line 943)
    ;   {runtime_call UncommonTrapBlob}
+0x1bc: nop  ;   {post_call_nop}
+0x1c0: movk xzr, #0x2b4
+0x1c4: movk xzr, #0x200
+0x1c8: mov w1, #-0xa
+0x1cc: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.CacheProbe::sumXorOutside@12 (line 943)
    ;   {runtime_call UncommonTrapBlob}
+0x1d0: nop  ;   {post_call_nop}
+0x1d4: movk xzr, #0x2c8
+0x1d8: movk xzr, #0x300
+0x1dc: adr x8, #+0x170  ;   {internal_word}
+0x1e0: str x8, [x28, #0x4c0]
+0x1e4: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1e8: mov x8, #0x4180  ;   {runtime_call Stub::method_entry_barrier}
+0x1ec: movk x8, #0x1b87, lsl #16
+0x1f0: movk x8, #1, lsl #32
+0x1f4: blr x8
+0x1f8: b #+0x24
+0x1fc: udf #1  ;   {entry_guard}
